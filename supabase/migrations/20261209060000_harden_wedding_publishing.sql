-- Corrective migration for publishing migrations that may already have been
-- applied. This preserves the existing invitation table, bucket and RLS.
alter table public.invitations add constraint invitations_id_owner_unique unique (id, owner_id);

create table public.invitation_publication_entitlements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  invitation_id uuid not null,
  source text not null check (source in ('development', 'payment')),
  package_id text not null check (char_length(package_id) between 1 and 80),
  status text not null check (status in ('active', 'revoked', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (owner_id, invitation_id, source),
  foreign key (invitation_id, owner_id) references public.invitations(id, owner_id) on delete cascade
);
alter table public.invitation_publication_entitlements enable row level security;
revoke all on public.invitation_publication_entitlements from public, anon, authenticated;
grant all on public.invitation_publication_entitlements to service_role;

create table public.invitation_published_assets (
  owner_id uuid not null,
  invitation_id uuid not null,
  object_name text not null,
  primary key (invitation_id, object_name),
  foreign key (invitation_id, owner_id) references public.invitations(id, owner_id) on delete cascade,
  check (object_name ~ ('^' || owner_id::text || '/' || invitation_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$'))
);
alter table public.invitation_published_assets enable row level security;
revoke all on public.invitation_published_assets from public, anon, authenticated;
grant all on public.invitation_published_assets to service_role;

-- Authenticated draft CRUD remains intact; publication fields cannot be
-- included in direct INSERT or UPDATE requests.
revoke insert, update on public.invitations from authenticated;
grant insert (id, owner_id, template_id, title, content, theme_configuration, thumbnail, local_draft_id)
  on public.invitations to authenticated;
grant update (template_id, title, content, theme_configuration, thumbnail)
  on public.invitations to authenticated;

create or replace function public.snapshot_storage_paths(document jsonb)
returns setof text language plpgsql immutable set search_path = ''
as $$
declare child jsonb; candidate text;
begin
  if jsonb_typeof(document) = 'string' then
    candidate := document #>> '{}';
    if left(candidate, 10) = 'storage://' then return next substr(candidate, 11); end if;
  elsif jsonb_typeof(document) = 'array' then
    for child in select value from jsonb_array_elements(document) as values(value) loop
      return query select * from public.snapshot_storage_paths(child);
    end loop;
  elsif jsonb_typeof(document) = 'object' then
    for child in select value from jsonb_each(document) as values(key, value) loop
      return query select * from public.snapshot_storage_paths(child);
    end loop;
  end if;
end
$$;
revoke all on function public.snapshot_storage_paths(jsonb) from public, anon, authenticated;
grant execute on function public.snapshot_storage_paths(jsonb) to service_role;

create or replace function public.is_published_invitation_asset(object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when object_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp3|wav|ogg|m4a)$' then false
    else exists (
      select 1
      from public.invitation_published_assets a
      join public.invitations i on i.id = a.invitation_id and i.owner_id = a.owner_id
      where a.object_name = $1
        and a.owner_id::text = split_part($1, '/', 1)
        and a.invitation_id::text = split_part($1, '/', 2)
        and i.status = 'published' and i.published_at is not null and i.published_snapshot is not null
    )
  end
$$;
revoke all on function public.is_published_invitation_asset(text) from public;
grant execute on function public.is_published_invitation_asset(text) to anon, authenticated;

drop policy if exists "Published invitation assets can be signed publicly" on storage.objects;
create policy "Published invitation assets can be signed publicly" on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'invitation-assets' and public.is_published_invitation_asset(name)
  );

create or replace function public.publish_wedding_invitation(
  target_id uuid, target_owner uuid, candidate text, snapshot jsonb, asset_paths text[]
)
returns void language plpgsql security definer set search_path = ''
as $$
declare expected_paths text[]; submitted_paths text[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Publishing must use the trusted server authorization boundary';
  end if;
  if target_id is null or target_owner is null or candidate is null
    or char_length(candidate) not between 3 and 60
    or candidate !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or candidate in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www') then
    raise exception using errcode = '22023', message = 'Invalid wedding slug';
  end if;
  if snapshot is null or jsonb_typeof(snapshot) <> 'object' or pg_column_size(snapshot) > 4194304
    or jsonb_object_length(snapshot) <> 4
    or (snapshot - array['content','theme_configuration','title','version']) <> '{}'::jsonb
    or snapshot->>'version' is distinct from '1'
    or jsonb_typeof(snapshot->'title') is distinct from 'string'
    or char_length(btrim(snapshot->>'title')) not between 1 and 200
    or jsonb_typeof(snapshot->'theme_configuration') <> 'object'
    or jsonb_typeof(snapshot->'content') <> 'object'
    or jsonb_object_length(snapshot->'content') <> 5
    or ((snapshot->'content') - array['artwork','draft','images','version','wedding']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding}') is distinct from 'object'
    or jsonb_object_length(snapshot#>'{content,wedding}') <> 11
    or (snapshot#>'{content,wedding}' - array['id','couple','events','loveStory','gallery','theme','music','rsvp','guestbook','gift','sections']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple}') is distinct from 'object'
    or jsonb_object_length(snapshot#>'{content,wedding,couple}') <> 6
    or (snapshot#>'{content,wedding,couple}' - array['bride','groom','headline','date','heroImage','closingMessage']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple,bride}') is distinct from 'object'
    or jsonb_object_length(snapshot#>'{content,wedding,couple,bride}') <> 4
    or (snapshot#>'{content,wedding,couple,bride}' - array['name','fullName','introduction','photo']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple,groom}') is distinct from 'object'
    or jsonb_object_length(snapshot#>'{content,wedding,couple,groom}') <> 4
    or (snapshot#>'{content,wedding,couple,groom}' - array['name','fullName','introduction','photo']) <> '{}'::jsonb
    or snapshot#>>'{content,wedding,rsvp,enabled}' is distinct from 'false'
    or snapshot#>>'{content,wedding,guestbook,enabled}' is distinct from 'false'
    or jsonb_array_length(coalesce(snapshot#>'{content,wedding,guestbook,entries}', '[]'::jsonb)) <> 0
    or snapshot#>>'{content,wedding,sections,rsvp}' is distinct from 'false'
    or snapshot#>>'{content,wedding,sections,guestbook}' is distinct from 'false' then
    raise exception using errcode = '22023', message = 'Invalid or unsafe public invitation snapshot';
  end if;
  if not exists (
    select 1 from public.invitation_publication_entitlements e
    where e.owner_id = target_owner and e.invitation_id = target_id
      and e.status = 'active' and e.expires_at > now()
  ) then raise insufficient_privilege using message = 'No active publishing entitlement'; end if;
  if not exists (select 1 from public.invitations i where i.id = target_id and i.owner_id = target_owner for update) then
    raise no_data_found using message = 'Invitation not found for authorized owner';
  end if;
  if asset_paths is null then raise exception using errcode = '22023', message = 'Asset list is required'; end if;
  if exists (
    select 1 from unnest(asset_paths) p
    where p !~ ('^' || target_owner::text || '/' || target_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
  ) then raise exception using errcode = '22023', message = 'Asset belongs to a different account or invitation'; end if;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into expected_paths
    from public.snapshot_storage_paths(snapshot) p;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into submitted_paths from unnest(asset_paths) p;
  if expected_paths is distinct from submitted_paths then
    raise exception using errcode = '22023', message = 'Snapshot assets must exactly match authorized asset paths';
  end if;
  if exists (
    select 1 from unnest(submitted_paths) p
    where not exists (select 1 from storage.objects o where o.bucket_id = 'invitation-assets' and o.name = p)
  ) then raise exception using errcode = '22023', message = 'A published asset does not exist in the private bucket'; end if;

  update public.invitations i set wedding_slug = candidate, status = 'published', published_at = now(), published_snapshot = snapshot
    where i.id = target_id and i.owner_id = target_owner;
  if not found then raise no_data_found using message = 'Invitation not found'; end if;
  delete from public.invitation_published_assets where invitation_id = target_id;
  insert into public.invitation_published_assets(owner_id, invitation_id, object_name)
    select target_owner, target_id, p from unnest(submitted_paths) p;
end
$$;
revoke all on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) to service_role;
revoke all on function public.publish_wedding_invitation(uuid,text,jsonb) from public, anon, authenticated;

create or replace function public.unpublish_wedding_invitation(target_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare changed boolean;
begin
  update public.invitations set status = 'draft', published_at = null, published_snapshot = null
    where id = target_id and owner_id = (select auth.uid());
  changed := found;
  if changed then delete from public.invitation_published_assets where invitation_id = target_id; end if;
  return changed;
end
$$;
revoke all on function public.unpublish_wedding_invitation(uuid) from public;
grant execute on function public.unpublish_wedding_invitation(uuid) to authenticated;
