-- Existing editor uploads use stable object names and upsert=false. Prevent
-- browser clients from changing or deleting bytes behind saved references.
create policy "Invitation assets are immutable for clients" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'invitation-assets')
  with check (bucket_id <> 'invitation-assets');
create policy "Invitation assets cannot be deleted by clients" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'invitation-assets');

alter table public.pending_publication_operations add column assets_protected_at timestamptz;

create table public.pending_publication_assets (
  operation_id uuid not null references public.pending_publication_operations(id) on delete restrict,
  object_name text not null,
  primary key (operation_id, object_name)
);
alter table public.pending_publication_assets enable row level security;
revoke all on public.pending_publication_assets from public, anon, authenticated, service_role;

-- Find editor-local media identifiers regardless of their position in the
-- document, including nested gallery, gift QR and uploaded music settings.
create function public.pending_snapshot_asset_keys(document jsonb)
returns setof text language plpgsql immutable set search_path = '' as $$
declare child jsonb; value text;
begin
  if jsonb_typeof(document) = 'string' then
    value := document #>> '{}';
    if value ~ '^(local-image:|local:)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return next value;
    end if;
  elsif jsonb_typeof(document) = 'array' then
    for child in select jsonb_array_elements(document) loop
      return query select * from public.pending_snapshot_asset_keys(child);
    end loop;
  elsif jsonb_typeof(document) = 'object' then
    for child in select e.value from jsonb_each(document) e loop
      return query select * from public.pending_snapshot_asset_keys(child);
    end loop;
  end if;
end
$$;
revoke all on function public.pending_snapshot_asset_keys(jsonb) from public, anon, authenticated, service_role;

create function public.protect_pending_publication_assets()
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
    perform 1 from storage.objects where bucket_id = 'invitation-assets' and name = item.path for update;
    if not found then
      raise exception using errcode = '23514', message = 'Pending asset is missing';
    end if;
  end loop;
  new.assets_protected_at := clock_timestamp();
  return new;
end
$$;
revoke all on function public.protect_pending_publication_assets() from public, anon, authenticated, service_role;
create trigger pending_publication_validate_assets before insert on public.pending_publication_operations
  for each row execute function public.protect_pending_publication_assets();

create function public.record_pending_publication_assets()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.pending_publication_assets(operation_id, object_name)
    select new.id, e.value from jsonb_each_text(new.asset_map) e group by e.value;
  return new;
end
$$;
revoke all on function public.record_pending_publication_assets() from public, anon, authenticated, service_role;
create trigger pending_publication_record_assets after insert on public.pending_publication_operations
  for each row execute function public.record_pending_publication_assets();

-- Retain even malformed historical maps as references; only mark a snapshot
-- ready when its complete map and all owned objects can be validated.
insert into public.pending_publication_assets(operation_id, object_name)
  select op.id, e.value from public.pending_publication_operations op
  cross join lateral jsonb_each_text(op.asset_map) e group by op.id, e.value;
update public.pending_publication_operations op set assets_protected_at = clock_timestamp()
where array(select distinct key from public.pending_snapshot_asset_keys(
        jsonb_build_array(op.content_snapshot->'content', op.theme_snapshot)) key order by key)
      = array(select key from jsonb_object_keys(op.asset_map) key order by key)
  and not exists (
    select 1 from public.pending_publication_assets a
    where a.operation_id = op.id and (
      a.object_name !~ ('^' || op.owner_id::text || '/' || op.invitation_id::text ||
        '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
      or not exists (select 1 from storage.objects o where o.bucket_id = 'invitation-assets' and o.name = a.object_name)
    )
  );

-- A privileged Storage caller must not overwrite or delete retained bytes
-- either. The object-row lock above serializes this guard with preparation.
create function public.guard_referenced_invitation_asset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.bucket_id = 'invitation-assets' and (
    exists (
      select 1 from public.pending_publication_assets a
      join public.pending_publication_operations op on op.id = a.operation_id
      where a.object_name = old.name and op.status in ('reserved', 'consumed')
    )
    or exists (select 1 from public.invitation_publications p where old.name = any(p.asset_paths))
    or exists (select 1 from public.invitation_published_assets a where a.object_name = old.name)
    or exists (select 1 from public.invitation_republication_assets a where a.object_name = old.name)
    or exists (select 1 from public.payment_fulfillment_assets a where a.destination_path = old.name)
  ) then
    raise exception using errcode = '23514', message = 'Referenced invitation asset cannot be changed';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
revoke all on function public.guard_referenced_invitation_asset() from public, anon, authenticated, service_role;
create trigger invitation_assets_guard_references before update or delete on storage.objects
  for each row execute function public.guard_referenced_invitation_asset();

create function public.pending_publication_assets_ready(p_operation uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pending_publication_operations op
    where op.id = p_operation and op.owner_id = p_owner and op.status = 'reserved'
      and op.assets_protected_at is not null and op.expires_at > now()
      and not exists (
        select distinct value from jsonb_each_text(op.asset_map)
        except select object_name from public.pending_publication_assets where operation_id = op.id
      )
      and not exists (
        select object_name from public.pending_publication_assets where operation_id = op.id
        except select distinct value from jsonb_each_text(op.asset_map)
      )
      and not exists (
        select 1 from public.pending_publication_assets a
        where a.operation_id = op.id and (
          a.object_name !~ ('^' || op.owner_id::text || '/' || op.invitation_id::text ||
            '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
          or not exists (select 1 from storage.objects o where o.bucket_id = 'invitation-assets' and o.name = a.object_name)
        )
      )
  )
$$;
revoke all on function public.pending_publication_assets_ready(uuid,uuid) from public, anon, authenticated;
grant execute on function public.pending_publication_assets_ready(uuid,uuid) to service_role;
