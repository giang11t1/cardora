alter table public.invitation_asset_deletion_claims
  add column cleanup_lease_token uuid,
  add column cleanup_lease_expires_at timestamptz;

create function public.list_invitation_asset_cleanup_claims(p_limit integer)
returns table(id uuid, bucket_id text, object_name text, object_id uuid, state text)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset cleanup requires the trusted cleanup service';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception using errcode = '22023', message = 'Invalid cleanup batch size';
  end if;
  return query
    select c.id, c.bucket_id, c.object_name, c.object_id, c.state
    from public.invitation_asset_deletion_claims c
    where c.state <> 'deleted'
      and (c.cleanup_lease_expires_at is null or c.cleanup_lease_expires_at <= clock_timestamp())
    order by c.created_at, c.id
    limit p_limit;
end
$$;
revoke all on function public.list_invitation_asset_cleanup_claims(integer) from public, anon, authenticated;
grant execute on function public.list_invitation_asset_cleanup_claims(integer) to service_role;

create table public.invitation_asset_cleanup_cursor (
  singleton boolean primary key default true check (singleton),
  after_name text
);
insert into public.invitation_asset_cleanup_cursor(singleton, after_name) values (true, null);
revoke all on public.invitation_asset_cleanup_cursor from public, anon, authenticated, service_role;

create function public.list_invitation_asset_cleanup_candidates(p_limit integer)
returns table(bucket_id text, object_name text)
language plpgsql security definer set search_path = '' as $$
declare cursor_name text; names text[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset cleanup requires the trusted cleanup service';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception using errcode = '22023', message = 'Invalid cleanup scan size';
  end if;
  select c.after_name into cursor_name
    from public.invitation_asset_cleanup_cursor c where c.singleton for update;
  select coalesce(array_agg(page.name order by page.name), array[]::text[]) into names
    from (
      select o.name
      from storage.objects o
      where o.bucket_id = 'invitation-assets'
        and (cursor_name is null or o.name > cursor_name)
        and o.owner_id is not null
        and o.name ~ ('^' || o.owner_id ||
          '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
          '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
        and not exists (select 1 from public.invitation_asset_deletion_claims c
          where c.bucket_id = o.bucket_id and c.object_id = o.id)
      order by o.name
      limit p_limit
    ) page;
  if cardinality(names) = 0 and cursor_name is not null then
    select coalesce(array_agg(page.name order by page.name), array[]::text[]) into names
      from (
        select o.name
        from storage.objects o
        where o.bucket_id = 'invitation-assets'
          and o.owner_id is not null
          and o.name ~ ('^' || o.owner_id ||
            '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
            '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
          and not exists (select 1 from public.invitation_asset_deletion_claims c
            where c.bucket_id = o.bucket_id and c.object_id = o.id)
        order by o.name
        limit p_limit
      ) page;
  end if;
  update public.invitation_asset_cleanup_cursor set after_name =
    case when cardinality(names) = p_limit then names[cardinality(names)] else null end
    where singleton;
  return query select 'invitation-assets'::text, unnest(names);
end
$$;
revoke all on function public.list_invitation_asset_cleanup_candidates(integer) from public, anon, authenticated;
grant execute on function public.list_invitation_asset_cleanup_candidates(integer) to service_role;

create function public.preview_invitation_asset_cleanup_candidates(p_limit integer)
returns table(bucket_id text, object_name text)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset cleanup requires the trusted cleanup service';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception using errcode = '22023', message = 'Invalid cleanup scan size';
  end if;
  return query
    select o.bucket_id, o.name
    from storage.objects o
    where o.bucket_id = 'invitation-assets'
      and o.owner_id is not null
      and o.name ~ ('^' || o.owner_id ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
        '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
    order by o.name
    limit p_limit;
end
$$;
revoke all on function public.preview_invitation_asset_cleanup_candidates(integer) from public, anon, authenticated;
grant execute on function public.preview_invitation_asset_cleanup_candidates(integer) to service_role;

create function public.preview_invitation_asset_deletion(p_bucket text, p_name text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare obj storage.objects%rowtype; identity public.invitation_asset_identities%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset cleanup requires the trusted cleanup service';
  end if;
  perform public.lock_invitation_asset(p_bucket, p_name);
  select * into obj from storage.objects where bucket_id = p_bucket and name = p_name for update;
  if not found or p_bucket <> 'invitation-assets' or obj.owner_id is null or p_name !~ ('^' || obj.owner_id ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
    '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$') then
    return false;
  end if;
  if exists (select 1 from public.invitation_asset_deletion_claims c
    where c.bucket_id = p_bucket and (c.object_id = obj.id or c.object_name = p_name))
    or public.asset_deletion_references(p_bucket, p_name, obj.id) then
    return false;
  end if;
  select * into identity from public.invitation_asset_identities a
    where a.bucket_id = p_bucket and a.object_name = p_name;
  if found and (identity.status <> 'ready' or identity.verified_at is null or identity.object_id is distinct from obj.id) then
    return false;
  end if;
  return true;
end
$$;
revoke all on function public.preview_invitation_asset_deletion(text,text) from public, anon, authenticated;
grant execute on function public.preview_invitation_asset_deletion(text,text) to service_role;

create function public.acquire_invitation_asset_cleanup_lease(p_claim uuid, p_lease_seconds integer)
returns table(id uuid, bucket_id text, object_name text, object_id uuid, state text, lease_token uuid)
language plpgsql security definer set search_path = '' as $$
declare c public.invitation_asset_deletion_claims%rowtype; token uuid := gen_random_uuid();
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset cleanup requires the trusted cleanup service';
  end if;
  if p_lease_seconds is null or p_lease_seconds < 30 or p_lease_seconds > 600 then
    raise exception using errcode = '22023', message = 'Invalid cleanup lease duration';
  end if;
  select * into c from public.invitation_asset_deletion_claims claim_row
    where claim_row.id = p_claim for update;
  if not found or c.state = 'deleted'
    or (c.cleanup_lease_expires_at is not null and c.cleanup_lease_expires_at > clock_timestamp()) then
    return;
  end if;
  update public.invitation_asset_deletion_claims target
    set cleanup_lease_token = token,
      cleanup_lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds)
    where target.id = c.id
    returning target.* into c;
  return query select c.id, c.bucket_id, c.object_name, c.object_id, c.state, token;
end
$$;
revoke all on function public.acquire_invitation_asset_cleanup_lease(uuid,integer) from public, anon, authenticated;
grant execute on function public.acquire_invitation_asset_cleanup_lease(uuid,integer) to service_role;

create function public.record_invitation_asset_cleanup_outcome(
  p_claim uuid, p_lease_token uuid, p_outcome text, p_detail text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare c public.invitation_asset_deletion_claims%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Asset cleanup requires the trusted cleanup service';
  end if;
  if p_outcome not in ('deleted','failed','uncertain') or length(coalesce(p_detail,'')) > 1000 then
    raise exception using errcode = '22023', message = 'Invalid deletion outcome';
  end if;
  select * into c from public.invitation_asset_deletion_claims claim_row
    where claim_row.id = p_claim for update;
  if not found or c.state <> 'deleting' or c.cleanup_lease_token is distinct from p_lease_token
    or c.cleanup_lease_expires_at is null or c.cleanup_lease_expires_at <= clock_timestamp() then
    raise exception using errcode = '23514', message = 'Cleanup lease is stale or deletion is not in flight';
  end if;
  perform public.lock_invitation_asset(c.bucket_id, c.object_name);
  if p_outcome = 'deleted' and exists (select 1 from storage.objects
    where id = c.object_id and bucket_id = c.bucket_id and name = c.object_name) then
    raise exception using errcode = '23514', message = 'Storage object still exists';
  end if;
  update public.invitation_asset_deletion_claims set state = p_outcome, outcome_at = clock_timestamp(),
    outcome_detail = p_detail,
    cleanup_lease_token = case when p_outcome = 'uncertain' then cleanup_lease_token else null end,
    cleanup_lease_expires_at = case when p_outcome = 'uncertain' then cleanup_lease_expires_at else null end
    where id = c.id;
end
$$;
revoke all on function public.record_invitation_asset_cleanup_outcome(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.record_invitation_asset_cleanup_outcome(uuid,uuid,text,text) to service_role;

create or replace function public.record_invitation_asset_deletion_outcome(
  p_claim uuid, p_outcome text, p_detail text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare c public.invitation_asset_deletion_claims%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Deletion outcomes require the trusted cleanup service';
  end if;
  select * into c from public.invitation_asset_deletion_claims claim_row
    where claim_row.id = p_claim for update;
  if not found or c.cleanup_lease_token is not null then
    raise exception using errcode = '23514', message = 'Claim is leased to an active cleanup worker';
  end if;
  if p_outcome not in ('deleted','failed','uncertain') or length(coalesce(p_detail,'')) > 1000
    or c.state <> 'deleting' then
    raise exception using errcode = '22023', message = 'Invalid deletion outcome';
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
