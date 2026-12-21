create table public.invitation_asset_deletion_claims (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null check (bucket_id = 'invitation-assets'),
  object_name text not null,
  object_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete restrict,
  invitation_id uuid,
  asset_key text,
  state text not null default 'claimed'
    check (state in ('claimed', 'deleting', 'failed', 'uncertain', 'deleted')),
  created_at timestamptz not null default clock_timestamp(),
  deletion_started_at timestamptz,
  outcome_at timestamptz,
  outcome_detail text,
  unique (bucket_id, object_name),
  unique (bucket_id, object_id),
  check ((invitation_id is null) = (asset_key is null))
);
alter table public.invitation_asset_deletion_claims enable row level security;
revoke all on public.invitation_asset_deletion_claims from public, anon, authenticated, service_role;

create function public.lock_invitation_asset(p_bucket text, p_name text)
returns void language sql volatile security definer set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'cardora:invitation-asset:' || p_bucket || ':' || p_name, 0))
$$;
revoke all on function public.lock_invitation_asset(text,text) from public, anon, authenticated, service_role;

create function public.assert_invitation_asset_unclaimed(p_bucket text, p_name text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.lock_invitation_asset(p_bucket, p_name);
  if exists (select 1 from public.invitation_asset_deletion_claims c
    where c.bucket_id = p_bucket and c.object_name = p_name) then
    raise exception using errcode = '23514', message = 'Invitation asset is claimed for deletion';
  end if;
end
$$;
revoke all on function public.assert_invitation_asset_unclaimed(text,text) from public, anon, authenticated, service_role;

create function public.guard_asset_reference_claim()
returns trigger language plpgsql security definer set search_path = '' as $$
declare candidate text;
begin
  if new.bucket_id <> 'invitation-assets' then return new; end if;
  if new.object_name is not null then
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, new.object_name);
  end if;
  if new.unresolved_candidate_object_name is not null then
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, new.unresolved_candidate_object_name);
  end if;
  if new.asset_key ~ '^(local-image:|local:)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    candidate := new.owner_id::text || '/' || new.invitation_id::text || '/' || split_part(new.asset_key, ':', 2);
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate || '.jpg');
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate || '.png');
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate || '.webp');
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate || '.mp3');
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate || '.wav');
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate || '.ogg');
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate || '.m4a');
    select a.object_name into candidate from public.invitation_asset_identities a
      where a.owner_id = new.owner_id and a.invitation_id = new.invitation_id
        and a.asset_key = new.asset_key;
    if candidate is not null then
      perform public.assert_invitation_asset_unclaimed(new.bucket_id, candidate);
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.guard_asset_reference_claim() from public, anon, authenticated, service_role;
create trigger invitation_draft_asset_deletion_claim
before insert or update on public.invitation_draft_assets
for each row execute function public.guard_asset_reference_claim();

create function public.guard_asset_identity_claim()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_invitation_asset_unclaimed(new.bucket_id, new.object_name);
  if new.status = 'ready' and new.object_id is not null and exists (
    select 1 from public.invitation_asset_deletion_claims c
    where c.bucket_id = new.bucket_id and c.object_id = new.object_id
  ) then raise exception using errcode = '23514', message = 'Invitation asset is claimed for deletion'; end if;
  return new;
end
$$;
revoke all on function public.guard_asset_identity_claim() from public, anon, authenticated, service_role;
create trigger invitation_asset_identity_deletion_claim
before insert or update on public.invitation_asset_identities
for each row execute function public.guard_asset_identity_claim();

create or replace function public.reserve_invitation_asset_upload(
  p_invitation_id uuid, p_asset_key text, p_object_name text
) returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid := auth.uid(); kind text; prefix text; existing public.invitation_asset_identities%rowtype;
begin
  if owner is null or p_asset_key is null
    or p_asset_key !~ '^(local-image:|local:)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = '42501', message = 'Authenticated owner and valid asset identity required';
  end if;
  perform 1 from public.invitations where id = p_invitation_id and owner_id = owner for update;
  if not found then raise exception using errcode = 'P0002', message = 'Invitation not found'; end if;
  kind := case when p_asset_key like 'local-image:%' then 'image' else 'music' end;
  prefix := owner::text || '/' || p_invitation_id::text || '/' || split_part(p_asset_key, ':', 2);
  perform public.assert_invitation_asset_unclaimed('invitation-assets', p_object_name);
  select * into existing from public.invitation_asset_identities
    where owner_id = owner and invitation_id = p_invitation_id and asset_key = p_asset_key for update;
  if p_object_name is null or (existing.object_name = p_object_name or (
    (kind = 'image' and p_object_name in (prefix || '.jpg', prefix || '.png', prefix || '.webp'))
    or (kind = 'music' and p_object_name in (prefix || '.mp3', prefix || '.wav', prefix || '.ogg', prefix || '.m4a'))
  )) is not true then raise exception using errcode = '23514', message = 'Invalid asset object identity'; end if;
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

create or replace function public.complete_asset_verification(
  p_owner uuid, p_invitation uuid, p_key text, p_object uuid, p_size bigint, p_sha256 text
) returns void language plpgsql security definer set search_path = '' as $$
declare a public.invitation_asset_identities%rowtype; o storage.objects%rowtype;
begin
  perform 1 from public.invitations where id = p_invitation and owner_id = p_owner for update;
  if not found then raise exception using errcode = '42501', message = 'Invitation not found'; end if;
  select * into a from public.invitation_asset_identities
    where owner_id = p_owner and invitation_id = p_invitation and asset_key = p_key for update;
  if not found then raise exception using errcode = '42501', message = 'Asset reservation not found'; end if;
  perform public.assert_invitation_asset_unclaimed(a.bucket_id, a.object_name);
  select * into o from storage.objects where bucket_id = a.bucket_id and name = a.object_name for update;
  if not found or o.id is distinct from p_object or o.owner_id is distinct from p_owner::text
    or (a.object_id is not null and a.object_id <> o.id)
    or o.metadata->>'size' is distinct from p_size::text then
    raise exception using errcode = '23514', message = 'Asset object changed or is invalid';
  end if;
  if p_size is null or p_size not between 1 and 15728640
    or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or (a.verified_at is not null and (a.verified_sha256 <> p_sha256 or a.verified_size <> p_size)) then
    raise exception using errcode = '23514', message = 'Invalid or remapped verified asset';
  end if;
  update public.invitation_asset_identities set object_id = o.id, status = 'ready',
    verified_at = coalesce(verified_at, clock_timestamp()), verified_size = p_size, verified_sha256 = p_sha256
    where owner_id = p_owner and invitation_id = p_invitation and asset_key = p_key;
  update public.invitation_draft_assets set object_name = o.name
    where owner_id = p_owner and invitation_id = p_invitation and asset_key = p_key
      and object_name is distinct from o.name;
end
$$;

create or replace function public.protect_pending_publication_assets()
returns trigger language plpgsql security definer set search_path = '' as $$
declare item record; actual_keys text[]; expected_keys text[];
begin
  select coalesce(array_agg(distinct key order by key), array[]::text[]) into actual_keys
    from public.pending_snapshot_asset_keys(jsonb_build_array(new.content_snapshot->'content', new.theme_snapshot)) key;
  select coalesce(array_agg(key order by key), array[]::text[]) into expected_keys
    from jsonb_object_keys(new.asset_map) key;
  if actual_keys is distinct from expected_keys then
    raise exception using errcode = '23514', message = 'Pending asset map does not match the saved snapshot';
  end if;
  for item in select distinct e.value as path from jsonb_each_text(new.asset_map) e order by e.value loop
    if item.path !~ ('^' || new.owner_id::text || '/' || new.invitation_id::text ||
      '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$') then
      raise exception using errcode = '23514', message = 'Pending asset does not belong to invitation';
    end if;
    perform public.assert_invitation_asset_unclaimed('invitation-assets', item.path);
    perform 1 from storage.objects where bucket_id = 'invitation-assets' and name = item.path
      and owner_id = new.owner_id::text for update;
    if not found then raise exception using errcode = '23514', message = 'Pending asset is missing or unauthorized'; end if;
    if not exists (select 1 from public.invitation_asset_identities a
      where a.owner_id = new.owner_id and a.invitation_id = new.invitation_id
        and a.asset_key = (select key from public.pending_snapshot_asset_keys(
          jsonb_build_array(new.content_snapshot->'content', new.theme_snapshot)) key
          where new.asset_map ->> key = item.path limit 1)
        and a.object_name = item.path and a.verified_at is not null and a.object_id is not null) then
      raise exception using errcode = '23514', message = 'Pending asset has no trusted verified identity';
    end if;
  end loop;
  new.assets_protected_at := clock_timestamp();
  return new;
end
$$;

create function public.guard_snapshot_asset_paths()
returns trigger language plpgsql security definer set search_path = '' as $$
declare path text; destination_path text; row_data jsonb; paths text[];
begin
  row_data := to_jsonb(new);
  if tg_table_name = 'invitation_publications' then
    paths := coalesce(new.asset_paths, array[]::text[]);
  elsif tg_table_name = 'invitation_published_assets' then
    paths := array[new.object_name];
  elsif tg_table_name = 'invitation_republication_assets' then
    paths := array[new.object_name];
  elsif tg_table_name = 'payment_fulfillment_assets' then
    destination_path := row_data ->> 'destination_path';
    paths := array[row_data ->> 'source_path', destination_path];
  else
    return new;
  end if;
  for path in select distinct unnest(paths) order by 1 loop
    perform public.assert_invitation_asset_unclaimed('invitation-assets', path);
    if not (tg_table_name = 'payment_fulfillment_assets' and path = destination_path)
      and not exists (select 1 from storage.objects where bucket_id = 'invitation-assets' and name = path) then
      raise exception using errcode = '23514', message = 'Referenced invitation asset is missing';
    end if;
  end loop;
  return new;
end
$$;
revoke all on function public.guard_snapshot_asset_paths() from public, anon, authenticated, service_role;
create trigger invitation_publication_asset_claim before insert or update of asset_paths on public.invitation_publications
for each row execute function public.guard_snapshot_asset_paths();
create trigger invitation_legacy_asset_claim before insert or update on public.invitation_published_assets
for each row execute function public.guard_snapshot_asset_paths();
create trigger invitation_republication_asset_claim before insert or update on public.invitation_republication_assets
for each row execute function public.guard_snapshot_asset_paths();
create trigger payment_fulfillment_asset_claim before insert or update on public.payment_fulfillment_assets
for each row execute function public.guard_snapshot_asset_paths();

create function public.guard_payment_preparation_asset_claim()
returns trigger language plpgsql security definer set search_path = '' as $$
declare path text;
begin
  for path in select distinct value from jsonb_each_text(new.asset_map) order by value loop
    if exists (select 1 from storage.objects where bucket_id = 'invitation-assets' and name = path)
      or path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp3|wav|ogg|m4a)$' then
      perform public.assert_invitation_asset_unclaimed('invitation-assets', path);
    end if;
  end loop;
  return new;
end
$$;
revoke all on function public.guard_payment_preparation_asset_claim() from public, anon, authenticated, service_role;
create trigger payment_preparation_asset_claim before insert or update of asset_map on public.payment_preparations
for each row execute function public.guard_payment_preparation_asset_claim();

create or replace function public.guard_referenced_invitation_asset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.bucket_id <> 'invitation-assets' then return case when tg_op = 'DELETE' then old else new end; end if;
  perform public.lock_invitation_asset(old.bucket_id, old.name);
  if tg_op = 'DELETE' and coalesce(auth.role(), '') = 'service_role'
    and exists (select 1 from public.invitation_asset_deletion_claims c
      where c.bucket_id = old.bucket_id and c.object_name = old.name and c.object_id = old.id and c.state = 'deleting') then
    return old;
  end if;
  if tg_op = 'UPDATE' then
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, new.name);
  end if;
  if exists (select 1 from public.invitation_asset_deletion_claims c
      where c.bucket_id = old.bucket_id and (c.object_name = old.name or c.object_id = old.id))
    or exists (select 1 from public.invitation_asset_identities a
      where a.bucket_id = old.bucket_id and a.object_name = old.name)
    or exists (select 1 from public.invitation_draft_assets a where a.bucket_id = old.bucket_id
      and (a.object_name = old.name or a.unresolved_candidate_object_name = old.name))
    or exists (select 1 from public.pending_publication_assets a join public.pending_publication_operations op
      on op.id = a.operation_id where a.object_name = old.name and (op.status in ('reserved','consumed') or op.payment_order_id is not null))
    or exists (select 1 from public.invitation_publications p where old.name = any(p.asset_paths))
    or exists (select 1 from public.invitation_published_assets a where a.object_name = old.name)
    or exists (select 1 from public.invitation_republication_assets a where a.object_name = old.name)
    or exists (select 1 from public.payment_fulfillment_assets a where a.source_path = old.name or a.destination_path = old.name) then
    raise exception using errcode = '23514', message = 'Referenced or claimed invitation asset cannot be changed';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;

create function public.guard_invitation_asset_storage_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.bucket_id = 'invitation-assets' then
    perform public.assert_invitation_asset_unclaimed(new.bucket_id, new.name);
  end if;
  return new;
end
$$;
revoke all on function public.guard_invitation_asset_storage_write() from public, anon, authenticated, service_role;
create trigger invitation_asset_claim_storage_insert before insert on storage.objects
for each row execute function public.guard_invitation_asset_storage_write();

create function public.asset_deletion_references(p_bucket text, p_name text, p_object uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select
    exists (select 1 from public.invitation_draft_assets d where d.bucket_id = p_bucket
      and (d.object_name = p_name or d.unresolved_candidate_object_name = p_name
        or (d.asset_key ~ '^(local-image:|local:)[0-9a-f-]{36}$'
          and p_name like d.owner_id::text || '/' || d.invitation_id::text || '/' || split_part(d.asset_key,':',2) || '.%')))
    or exists (select 1 from public.invitation_asset_identities a where a.bucket_id = p_bucket
      and a.object_name = p_name and (a.status <> 'ready' or a.verified_at is null or a.object_id is null or a.object_id <> p_object))
    or exists (select 1 from public.pending_publication_assets a join public.pending_publication_operations op
      on op.id = a.operation_id where a.object_name = p_name and (op.status in ('reserved','consumed') or op.payment_order_id is not null))
    or exists (select 1 from public.invitation_publications p where p_bucket = 'invitation-assets' and p_name = any(p.asset_paths))
    or exists (select 1 from public.invitation_published_assets a where a.object_name = p_name)
    or exists (select 1 from public.invitation_republication_assets a where a.object_name = p_name)
    or exists (select 1 from public.payment_fulfillment_assets a where a.source_path = p_name or a.destination_path = p_name)
    or exists (select 1 from public.payment_preparations p
      cross join lateral jsonb_each_text(p.asset_map) e
      where e.value = p_name and (p.status = 'active' or p.payment_order_id is not null))
    or exists (select 1 from public.pending_publication_operations op
      cross join lateral jsonb_each_text(op.asset_map) e
      where e.value = p_name and (op.status in ('reserved','consumed') or op.payment_order_id is not null))
    or exists (select 1 from public.invitations i where i.status = 'published'
      and p_name = any(array(select public.snapshot_storage_paths(i.published_snapshot))))
$$;
revoke all on function public.asset_deletion_references(text,text,uuid) from public, anon, authenticated, service_role;

create function public.create_invitation_asset_deletion_claim(p_bucket text, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare obj storage.objects%rowtype; claim public.invitation_asset_deletion_claims%rowtype;
  identity public.invitation_asset_identities%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset deletion claims require the trusted cleanup service';
  end if;
  if p_bucket <> 'invitation-assets' or p_name is null then
    raise exception using errcode = '22023', message = 'Invalid managed asset';
  end if;
  perform public.lock_invitation_asset(p_bucket, p_name);
  select * into obj from storage.objects where bucket_id = p_bucket and name = p_name for update;
  if not found then raise no_data_found using message = 'Storage object does not exist'; end if;
  if obj.owner_id is null or p_name !~ ('^' || obj.owner_id ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
    '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$') then
    raise exception using errcode = '22023', message = 'Invalid managed Storage object path';
  end if;
  select * into claim from public.invitation_asset_deletion_claims
    where bucket_id = p_bucket and object_id = obj.id;
  if found then return claim.id; end if;
  if public.asset_deletion_references(p_bucket, p_name, obj.id) then
    raise exception using errcode = '23514', message = 'Invitation asset is still protected';
  end if;
  select * into identity from public.invitation_asset_identities a
    where a.bucket_id = p_bucket and a.object_name = p_name for update;
  if found then
    if identity.status <> 'ready' or identity.verified_at is null or identity.object_id is distinct from obj.id then
      raise exception using errcode = '23514', message = 'Unverified or unresolved asset identity remains protected';
    end if;
  end if;
  insert into public.invitation_asset_deletion_claims(bucket_id, object_name, object_id, owner_id, invitation_id, asset_key)
  values (p_bucket, p_name, obj.id, obj.owner_id::uuid, identity.invitation_id, identity.asset_key)
  returning * into claim;
  return claim.id;
end
$$;
revoke all on function public.create_invitation_asset_deletion_claim(text,text) from public, anon, authenticated;
grant execute on function public.create_invitation_asset_deletion_claim(text,text) to service_role;

create function public.get_invitation_asset_deletion_claim(p_claim uuid)
returns table(id uuid, bucket_id text, object_name text, object_id uuid, owner_id uuid,
  invitation_id uuid, asset_key text, state text, created_at timestamptz, deletion_started_at timestamptz,
  outcome_at timestamptz, outcome_detail text)
language sql security definer set search_path = '' as $$
  select c.id,c.bucket_id,c.object_name,c.object_id,c.owner_id,c.invitation_id,c.asset_key,c.state,
    c.created_at,c.deletion_started_at,c.outcome_at,c.outcome_detail
  from public.invitation_asset_deletion_claims c where c.id = p_claim
    and coalesce(auth.role(), '') = 'service_role'
$$;
revoke all on function public.get_invitation_asset_deletion_claim(uuid) from public, anon, authenticated;
grant execute on function public.get_invitation_asset_deletion_claim(uuid) to service_role;

create function public.begin_invitation_asset_deletion(p_claim uuid)
returns table(id uuid, bucket_id text, object_name text, object_id uuid, state text)
language plpgsql security definer set search_path = '' as $$
declare c public.invitation_asset_deletion_claims%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset deletion requires the trusted cleanup service';
  end if;
  select * into c from public.invitation_asset_deletion_claims claim_row where claim_row.id = p_claim for update;
  if not found then raise no_data_found using message = 'Deletion claim not found'; end if;
  perform public.lock_invitation_asset(c.bucket_id, c.object_name);
  if c.state = 'deleted' then raise exception using errcode = '23514', message = 'Asset deletion already recorded'; end if;
  if c.state <> 'deleting' then
    update public.invitation_asset_deletion_claims as target set state = 'deleting',
      deletion_started_at = coalesce(deletion_started_at, clock_timestamp()), outcome_at = null, outcome_detail = null
      where target.id = c.id returning target.* into c;
  end if;
  return query select c.id,c.bucket_id,c.object_name,c.object_id,c.state;
end
$$;
revoke all on function public.begin_invitation_asset_deletion(uuid) from public, anon, authenticated;
grant execute on function public.begin_invitation_asset_deletion(uuid) to service_role;

create function public.record_invitation_asset_deletion_outcome(p_claim uuid, p_outcome text, p_detail text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.invitation_asset_deletion_claims%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Deletion outcomes require the trusted cleanup service';
  end if;
  if p_outcome not in ('deleted','failed','uncertain') or length(coalesce(p_detail,'')) > 1000 then
    raise exception using errcode = '22023', message = 'Invalid deletion outcome';
  end if;
  select * into c from public.invitation_asset_deletion_claims where id = p_claim for update;
  if not found or c.state <> 'deleting' then
    raise exception using errcode = '23514', message = 'Claim is stale or deletion is not in flight';
  end if;
  perform public.lock_invitation_asset(c.bucket_id, c.object_name);
  if p_outcome = 'deleted' and exists (select 1 from storage.objects
    where id = c.object_id and bucket_id = c.bucket_id and name = c.object_name) then
    raise exception using errcode = '23514', message = 'Storage object still exists';
  end if;
  update public.invitation_asset_deletion_claims set state = p_outcome, outcome_at = clock_timestamp(),
    outcome_detail = p_detail where id = c.id;
end
$$;
revoke all on function public.record_invitation_asset_deletion_outcome(uuid,text,text) from public, anon, authenticated;
grant execute on function public.record_invitation_asset_deletion_outcome(uuid,text,text) to service_role;
