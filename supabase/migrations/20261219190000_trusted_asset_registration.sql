-- Earlier mappings establish ownership but did not prove the bytes were read.
alter table public.invitation_asset_identities
  add column verified_at timestamptz,
  add column verified_size bigint,
  add column verified_sha256 text,
  add constraint invitation_asset_verification_complete check (
    (verified_at is null and verified_size is null and verified_sha256 is null)
    or (verified_at is not null and status = 'ready' and verified_size between 1 and 15728640
      and verified_sha256 ~ '^[0-9a-f]{64}$')
  );

revoke all on function public.register_invitation_asset_identity(uuid,text,text)
  from public, anon, authenticated, service_role;

-- Only the server can obtain the immutable object UUID and Storage metadata.
create function public.asset_verification_target(p_owner uuid, p_invitation uuid, p_key text)
returns table(bucket_id text, object_name text, object_id uuid, object_size bigint, status text,
  verified_at timestamptz, verified_size bigint, verified_sha256 text)
language sql security definer set search_path = '' as $$
  select a.bucket_id, a.object_name, o.id,
    case when o.metadata->>'size' ~ '^[0-9]{1,10}$' then (o.metadata->>'size')::bigint end,
    a.status, a.verified_at, a.verified_size, a.verified_sha256
  from public.invitation_asset_identities a
  join public.invitations i on i.id = a.invitation_id and i.owner_id = a.owner_id
  join storage.objects o on o.bucket_id = a.bucket_id and o.name = a.object_name
    and o.owner_id = a.owner_id::text and (a.object_id is null or a.object_id = o.id)
  where a.owner_id = p_owner and a.invitation_id = p_invitation and a.asset_key = p_key
$$;
revoke all on function public.asset_verification_target(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.asset_verification_target(uuid,uuid,text) to service_role;

create function public.complete_asset_verification(
  p_owner uuid, p_invitation uuid, p_key text, p_object uuid, p_size bigint, p_sha256 text
) returns void language plpgsql security definer set search_path = '' as $$
declare a public.invitation_asset_identities%rowtype; o storage.objects%rowtype;
begin
  if p_size is null or p_size not between 1 and 15728640
    or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '23514', message = 'Invalid verified asset';
  end if;
  perform 1 from public.invitations where id = p_invitation and owner_id = p_owner for update;
  if not found then raise exception using errcode = '42501', message = 'Invitation not found'; end if;
  select * into a from public.invitation_asset_identities
    where owner_id = p_owner and invitation_id = p_invitation and asset_key = p_key for update;
  if not found then raise exception using errcode = '42501', message = 'Asset reservation not found'; end if;
  select * into o from storage.objects where bucket_id = a.bucket_id and name = a.object_name for update;
  if not found or o.id is distinct from p_object or o.owner_id is distinct from p_owner::text
    or (a.object_id is not null and a.object_id <> o.id)
    or o.metadata->>'size' is distinct from p_size::text then
    raise exception using errcode = '23514', message = 'Asset object changed or is invalid';
  end if;
  if a.verified_at is not null and (a.verified_sha256 <> p_sha256 or a.verified_size <> p_size) then
    raise exception using errcode = '23514', message = 'Asset identity cannot be remapped';
  end if;
  update public.invitation_asset_identities set object_id = o.id, status = 'ready',
    verified_at = coalesce(verified_at, clock_timestamp()), verified_size = p_size, verified_sha256 = p_sha256
    where owner_id = p_owner and invitation_id = p_invitation and asset_key = p_key;
  update public.invitation_draft_assets set object_name = o.name
    where owner_id = p_owner and invitation_id = p_invitation and asset_key = p_key
      and object_name is distinct from o.name;
end
$$;
revoke all on function public.complete_asset_verification(uuid,uuid,text,uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.complete_asset_verification(uuid,uuid,text,uuid,bigint,text) to service_role;

-- Preserve candidates for protection, but do not describe old metadata-only
-- mappings as resolved until they have been independently read.
update public.invitation_draft_assets d
set unresolved_candidate_object_name = coalesce(d.unresolved_candidate_object_name, d.object_name),
    object_name = null
where d.asset_key ~ '^(local-image:|local:)'
  and exists (select 1 from public.invitation_asset_identities a
    where a.owner_id = d.owner_id and a.invitation_id = d.invitation_id
      and a.asset_key = d.asset_key and a.verified_at is null);

create or replace function public.write_invitation_draft_assets(
  p_id uuid, p_owner uuid, p_content jsonb, p_theme jsonb, p_revision timestamptz
) returns void language plpgsql security definer set search_path = '' as $$
declare item record; candidate text; previous_candidates jsonb;
begin
  select coalesce(jsonb_object_agg(asset_key, unresolved_candidate_object_name)
    filter (where unresolved_candidate_object_name is not null), '{}'::jsonb)
    into previous_candidates from public.invitation_draft_assets where invitation_id = p_id;
  delete from public.invitation_draft_assets where invitation_id = p_id;
  for item in
    select distinct key from public.pending_snapshot_asset_keys(jsonb_build_array(p_content, p_theme)) key
    union select distinct 'storage://' || path from public.snapshot_storage_paths(jsonb_build_array(p_content, p_theme)) path
    order by 1
  loop
    candidate := null;
    if item.key like 'storage://%' then
      candidate := substr(item.key, 11);
      if candidate !~ ('^' || p_owner::text ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
        '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$') then
        raise exception using errcode = '23514', message = 'Draft asset belongs to another account or has an invalid path';
      end if;
      perform 1 from storage.objects where bucket_id = 'invitation-assets' and name = candidate for update;
      if not found then raise exception using errcode = '23514', message = 'Draft storage asset is missing'; end if;
    else
      select a.object_name into candidate from public.invitation_asset_identities a
        join storage.objects o on o.id = a.object_id and o.bucket_id = a.bucket_id and o.name = a.object_name
        where a.owner_id = p_owner and a.invitation_id = p_id and a.asset_key = item.key
          and a.status = 'ready' and a.verified_at is not null for update of o;
    end if;
    insert into public.invitation_draft_assets(invitation_id, owner_id, asset_key, object_name, draft_revision, unresolved_candidate_object_name)
      values (p_id, p_owner, item.key, candidate, p_revision, previous_candidates ->> item.key);
  end loop;
end
$$;
create or replace function public.resolve_registered_draft_assets()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.invitation_draft_assets d set object_name = a.object_name
    from public.invitation_asset_identities a
    where d.invitation_id = new.id and d.owner_id = new.owner_id
      and a.invitation_id = d.invitation_id and a.owner_id = d.owner_id and a.asset_key = d.asset_key
      and a.status = 'ready' and a.verified_at is not null
      and d.object_name is distinct from a.object_name;
  return new;
end
$$;

alter function public.pending_publication_assets_ready(uuid,uuid) rename to pending_publication_assets_ready_before_verification;
revoke all on function public.pending_publication_assets_ready_before_verification(uuid,uuid) from public, anon, authenticated, service_role;
create function public.pending_publication_assets_ready(p_operation uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.pending_publication_assets_ready_before_verification(p_operation, p_owner)
    and not exists (
      select 1 from public.pending_publication_operations op
      cross join lateral jsonb_each_text(op.asset_map) e
      where op.id = p_operation and op.owner_id = p_owner and not exists (
        select 1 from public.invitation_asset_identities a
        join storage.objects o on o.id = a.object_id and o.bucket_id = a.bucket_id
          and o.name = a.object_name and o.owner_id = a.owner_id::text
        where a.owner_id = op.owner_id and a.invitation_id = op.invitation_id
          and a.asset_key = e.key and a.object_name = e.value and a.status = 'ready'
          and a.verified_at is not null and o.metadata->>'size' = a.verified_size::text
      )
    )
$$;
revoke all on function public.pending_publication_assets_ready(uuid,uuid) from public, anon, authenticated;
grant execute on function public.pending_publication_assets_ready(uuid,uuid) to service_role;
