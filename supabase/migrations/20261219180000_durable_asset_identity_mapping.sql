-- A mapping records the Storage object UUID as well as its path so a later
-- object recreated at the same path cannot silently inherit the identity.
create table public.invitation_asset_identities (
  owner_id uuid not null references auth.users(id) on delete restrict,
  invitation_id uuid not null,
  asset_key text not null check (asset_key ~ '^(local-image:|local:)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  asset_type text not null check (asset_type in ('image', 'music')),
  bucket_id text not null default 'invitation-assets' check (bucket_id = 'invitation-assets'),
  object_name text not null,
  object_id uuid,
  status text not null default 'uploading' check (status in ('uploading', 'ready')),
  created_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, invitation_id, asset_key),
  unique (bucket_id, object_name),
  foreign key (invitation_id, owner_id) references public.invitations(id, owner_id) on delete cascade,
  check ((asset_type = 'image') = (asset_key like 'local-image:%')),
  check ((status = 'ready') = (object_id is not null))
);
alter table public.invitation_asset_identities enable row level security;
revoke all on public.invitation_asset_identities from public, anon, authenticated, service_role;
grant select on public.invitation_asset_identities to authenticated, service_role;
create policy "Owners can read asset identities" on public.invitation_asset_identities
  for select to authenticated using (owner_id = (select auth.uid()));

-- A previously protected pending snapshot is persisted evidence of the mapping.
-- Ambiguous identities, shared paths, and objects without a matching uploader
-- remain unresolved rather than selecting a filename heuristically.
with candidates as (
  select distinct op.owner_id, op.invitation_id, entry.key as asset_key,
    entry.value as object_name, o.id as object_id
  from public.pending_publication_operations op
  cross join lateral jsonb_each_text(op.asset_map) entry
  join public.invitation_draft_assets d on d.invitation_id = op.invitation_id
    and d.owner_id = op.owner_id and d.asset_key = entry.key
  join storage.objects o on o.bucket_id = 'invitation-assets' and o.name = entry.value
    and o.owner_id = op.owner_id::text
  where op.assets_protected_at is not null
    and entry.key ~ '^(local-image:|local:)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and entry.value ~ ('^' || op.owner_id::text || '/' || op.invitation_id::text ||
      '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
    and ((entry.key like 'local-image:%' and entry.value ~ '\.(jpg|png|webp)$')
      or (entry.key like 'local:%' and entry.value ~ '\.(mp3|wav|ogg|m4a)$'))
), unambiguous as (
  select c.* from candidates c
  where (select count(*) from candidates x where x.owner_id = c.owner_id
    and x.invitation_id = c.invitation_id and x.asset_key = c.asset_key) = 1
    and (select count(*) from candidates x where x.object_name = c.object_name) = 1
)
insert into public.invitation_asset_identities(owner_id, invitation_id, asset_key, asset_type, object_name, object_id, status)
select owner_id, invitation_id, asset_key,
  case when asset_key like 'local-image:%' then 'image' else 'music' end, object_name, object_id, 'ready'
from unambiguous;

-- A reservation survives interrupted uploads and must be considered by any
-- future deletion-claim protocol. This task deliberately does not expire it.
create function public.reserve_invitation_asset_upload(
  p_invitation_id uuid, p_asset_key text, p_object_name text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  kind text;
  expected_prefix text;
  existing public.invitation_asset_identities%rowtype;
begin
  if owner is null or p_asset_key is null
    or p_asset_key !~ '^(local-image:|local:)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = '42501', message = 'Authenticated owner and valid asset identity required';
  end if;
  perform 1 from public.invitations where id = p_invitation_id and owner_id = owner for update;
  if not found then raise exception using errcode = 'P0002', message = 'Invitation not found'; end if;
  kind := case when p_asset_key like 'local-image:%' then 'image' else 'music' end;
  expected_prefix := owner::text || '/' || p_invitation_id::text || '/' || split_part(p_asset_key, ':', 2);
  select * into existing from public.invitation_asset_identities
    where owner_id = owner and invitation_id = p_invitation_id and asset_key = p_asset_key;
  if p_object_name is null or (existing.object_name = p_object_name or (
    (kind = 'image' and p_object_name in (expected_prefix || '.jpg', expected_prefix || '.png', expected_prefix || '.webp'))
    or (kind = 'music' and p_object_name in (expected_prefix || '.mp3', expected_prefix || '.wav',
      expected_prefix || '.ogg', expected_prefix || '.m4a'))
  )) is not true then raise exception using errcode = '23514', message = 'Invalid asset object identity'; end if;
  perform 1 from storage.objects where bucket_id = 'invitation-assets' and name = p_object_name for update;
  select * into existing from public.invitation_asset_identities
    where owner_id = owner and invitation_id = p_invitation_id and asset_key = p_asset_key for update;
  if found then
    if existing.object_name <> p_object_name then
      raise exception using errcode = '23514', message = 'An asset identity cannot be remapped';
    end if;
  else
    insert into public.invitation_asset_identities(owner_id, invitation_id, asset_key, asset_type, object_name)
      values (owner, p_invitation_id, p_asset_key, kind, p_object_name);
  end if;
end
$$;
revoke all on function public.reserve_invitation_asset_upload(uuid,text,text) from public, anon, service_role;
grant execute on function public.reserve_invitation_asset_upload(uuid,text,text) to authenticated;

-- This endpoint accepts only deterministic, owner-bound object paths and
-- verifies the Storage row and uploader rather than trusting a supplied path.
create function public.register_invitation_asset_identity(
  p_invitation_id uuid, p_asset_key text, p_object_name text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  obj storage.objects%rowtype;
  existing public.invitation_asset_identities%rowtype;
  kind text;
  expected_prefix text;
begin
  if owner is null or p_asset_key is null
    or p_asset_key !~ '^(local-image:|local:)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = '42501', message = 'Authenticated owner and valid asset identity required';
  end if;
  perform 1 from public.invitations where id = p_invitation_id and owner_id = owner for update;
  if not found then raise exception using errcode = 'P0002', message = 'Invitation not found'; end if;
  kind := case when p_asset_key like 'local-image:%' then 'image' else 'music' end;
  expected_prefix := owner::text || '/' || p_invitation_id::text || '/' || split_part(p_asset_key, ':', 2);
  select * into existing from public.invitation_asset_identities
    where owner_id = owner and invitation_id = p_invitation_id and asset_key = p_asset_key;
  if p_object_name is null or (existing.object_name = p_object_name or (
    (kind = 'image' and p_object_name in (expected_prefix || '.jpg', expected_prefix || '.png', expected_prefix || '.webp'))
    or (kind = 'music' and p_object_name in (expected_prefix || '.mp3', expected_prefix || '.wav',
      expected_prefix || '.ogg', expected_prefix || '.m4a'))
  )) is not true then raise exception using errcode = '23514', message = 'Invalid asset object identity'; end if;
  select * into obj from storage.objects where bucket_id = 'invitation-assets' and name = p_object_name for update;
  if not found or obj.owner_id is distinct from owner::text then
    raise exception using errcode = '23514', message = 'Uploaded Storage object is missing or belongs to another owner';
  end if;
  select * into existing from public.invitation_asset_identities
    where owner_id = owner and invitation_id = p_invitation_id and asset_key = p_asset_key for update;
  if found then
    if (existing.object_id is not null and existing.object_id <> obj.id) or existing.object_name <> obj.name then
      raise exception using errcode = '23514', message = 'An asset identity cannot be remapped';
    end if;
    update public.invitation_asset_identities set object_id = obj.id, status = 'ready'
      where owner_id = owner and invitation_id = p_invitation_id and asset_key = p_asset_key;
  else
    insert into public.invitation_asset_identities(owner_id, invitation_id, asset_key, asset_type, object_name, object_id, status)
      values (owner, p_invitation_id, p_asset_key, kind, obj.name, obj.id, 'ready');
  end if;
  update public.invitation_draft_assets set object_name = obj.name
    where invitation_id = p_invitation_id and owner_id = owner and asset_key = p_asset_key
      and object_name is distinct from obj.name;
end
$$;
revoke all on function public.register_invitation_asset_identity(uuid,text,text) from public, anon, service_role;
grant execute on function public.register_invitation_asset_identity(uuid,text,text) to authenticated;

-- A filename is not evidence that a local editor ID owns an object. Only a
-- completed registration may resolve a local ID.
drop trigger invitation_assets_link_draft on storage.objects;
alter table public.invitation_draft_assets add column unresolved_candidate_object_name text;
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
    union
    select distinct 'storage://' || path from public.snapshot_storage_paths(jsonb_build_array(p_content, p_theme)) path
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
        where a.owner_id = p_owner and a.invitation_id = p_id and a.asset_key = item.key and a.status = 'ready'
        for update of o;
    end if;
    insert into public.invitation_draft_assets(invitation_id, owner_id, asset_key, object_name, draft_revision, unresolved_candidate_object_name)
      values (p_id, p_owner, item.key, candidate, p_revision, previous_candidates ->> item.key);
  end loop;
end
$$;
update public.invitation_draft_assets
  set unresolved_candidate_object_name = object_name, object_name = null
  where asset_key like 'local-image:%' or asset_key like 'local:%';
update public.invitation_draft_assets d set object_name = a.object_name
  from public.invitation_asset_identities a
  where a.owner_id = d.owner_id and a.invitation_id = d.invitation_id
    and a.asset_key = d.asset_key and a.status = 'ready';

create or replace function public.guard_referenced_invitation_asset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.bucket_id = 'invitation-assets' and (
    exists (select 1 from public.invitation_asset_identities a where a.bucket_id = old.bucket_id and a.object_name = old.name)
    or exists (select 1 from public.invitation_draft_assets a where a.bucket_id = old.bucket_id and a.object_name = old.name)
    or exists (select 1 from public.invitation_draft_assets a where a.bucket_id = old.bucket_id and a.unresolved_candidate_object_name = old.name)
    or exists (
      select 1 from public.pending_publication_assets a
      join public.pending_publication_operations op on op.id = a.operation_id
      where a.object_name = old.name and op.status in ('reserved', 'consumed')
    )
    or exists (select 1 from public.invitation_publications p where old.name = any(p.asset_paths))
    or exists (select 1 from public.invitation_published_assets a where a.object_name = old.name)
    or exists (select 1 from public.invitation_republication_assets a where a.object_name = old.name)
    or exists (select 1 from public.payment_fulfillment_assets a where a.destination_path = old.name)
  ) then raise exception using errcode = '23514', message = 'Referenced invitation asset cannot be changed'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;

-- A later draft save can resolve music from an already registered upload.
create function public.resolve_registered_draft_assets()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.invitation_draft_assets d set object_name = a.object_name
    from public.invitation_asset_identities a
    where d.invitation_id = new.id and d.owner_id = new.owner_id
      and a.invitation_id = d.invitation_id and a.owner_id = d.owner_id and a.asset_key = d.asset_key
      and a.status = 'ready'
      and d.object_name is distinct from a.object_name;
  return new;
end
$$;
revoke all on function public.resolve_registered_draft_assets() from public, anon, authenticated, service_role;
create trigger invitations_zz_resolve_registered_assets
after insert or update of content, theme_configuration on public.invitations
for each row execute function public.resolve_registered_draft_assets();

alter function public.pending_publication_assets_ready(uuid,uuid) rename to pending_publication_assets_ready_before_identity;
revoke all on function public.pending_publication_assets_ready_before_identity(uuid,uuid) from public, anon, authenticated, service_role;
create function public.pending_publication_assets_ready(p_operation uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.pending_publication_assets_ready_before_identity(p_operation, p_owner)
    and not exists (
      select path from public.pending_publication_operations op
      cross join lateral public.snapshot_storage_paths(jsonb_build_array(op.content_snapshot, op.theme_snapshot)) path
      where op.id = p_operation and op.owner_id = p_owner
      except
      select object_name from public.pending_publication_assets where operation_id = p_operation
    )
    and not exists (
      select 1 from public.pending_publication_operations op
      cross join lateral jsonb_each_text(op.asset_map) entry
      where op.id = p_operation and op.owner_id = p_owner
        and not exists (
          select 1 from public.invitation_asset_identities a
          join storage.objects o on o.id = a.object_id and o.bucket_id = a.bucket_id and o.name = a.object_name
          where a.owner_id = op.owner_id and a.invitation_id = op.invitation_id
            and a.asset_key = entry.key and a.object_name = entry.value and a.status = 'ready'
        )
    )
$$;
revoke all on function public.pending_publication_assets_ready(uuid,uuid) from public, anon, authenticated;
grant execute on function public.pending_publication_assets_ready(uuid,uuid) to service_role;
