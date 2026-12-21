-- Local editor identifiers may exist before the bytes have been uploaded.
-- Keep such references explicitly unresolved instead of claiming readiness.
create table public.invitation_draft_assets (
  invitation_id uuid not null,
  owner_id uuid not null,
  asset_key text not null,
  bucket_id text not null default 'invitation-assets' check (bucket_id = 'invitation-assets'),
  object_name text,
  draft_revision timestamptz not null,
  primary key (invitation_id, asset_key),
  foreign key (invitation_id, owner_id) references public.invitations(id, owner_id) on delete cascade
);
create index invitation_draft_assets_object_idx on public.invitation_draft_assets(bucket_id, object_name)
  where object_name is not null;
alter table public.invitation_draft_assets enable row level security;
revoke all on public.invitation_draft_assets from public, anon, authenticated, service_role;
grant select on public.invitation_draft_assets to authenticated, service_role;
create policy "Owners can read draft asset references" on public.invitation_draft_assets
  for select to authenticated using (owner_id = (select auth.uid()));

create function public.write_invitation_draft_assets(
  p_id uuid, p_owner uuid, p_content jsonb, p_theme jsonb, p_revision timestamptz
) returns void language plpgsql security definer set search_path = '' as $$
declare item record; candidate text; prefix text;
begin
  delete from public.invitation_draft_assets where invitation_id = p_id;
  for item in
    select distinct key from public.pending_snapshot_asset_keys(
      jsonb_build_array(p_content, p_theme)) key
    union
    select distinct 'storage://' || path from public.snapshot_storage_paths(
      jsonb_build_array(p_content, p_theme)) path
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
      if not found then
        raise exception using errcode = '23514', message = 'Draft storage asset is missing';
      end if;
    elsif item.key like 'local-image:%' then
      prefix := p_owner::text || '/' || p_id::text || '/' || substr(item.key, 13);
      select name into candidate from storage.objects
        where bucket_id = 'invitation-assets' and name in (prefix || '.jpg', prefix || '.png', prefix || '.webp')
        order by name limit 1 for update;
    end if;
    insert into public.invitation_draft_assets(invitation_id, owner_id, asset_key, object_name, draft_revision)
      values (p_id, p_owner, item.key, candidate, p_revision);
  end loop;
end
$$;
revoke all on function public.write_invitation_draft_assets(uuid,uuid,jsonb,jsonb,timestamptz)
  from public, anon, authenticated, service_role;
create function public.sync_invitation_draft_assets()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.write_invitation_draft_assets(new.id, new.owner_id, new.content, new.theme_configuration, new.draft_revision);
  return new;
end
$$;
revoke all on function public.sync_invitation_draft_assets() from public, anon, authenticated, service_role;
create trigger invitations_sync_draft_assets after insert or update of content, theme_configuration on public.invitations
  for each row execute function public.sync_invitation_draft_assets();

create function public.link_uploaded_draft_image()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.bucket_id = 'invitation-assets' then
    update public.invitation_draft_assets a set object_name = new.name
    where a.object_name is null and a.asset_key like 'local-image:%'
      and new.name in (
        a.owner_id::text || '/' || a.invitation_id::text || '/' || substr(a.asset_key, 13) || '.jpg',
        a.owner_id::text || '/' || a.invitation_id::text || '/' || substr(a.asset_key, 13) || '.png',
        a.owner_id::text || '/' || a.invitation_id::text || '/' || substr(a.asset_key, 13) || '.webp'
      );
  end if;
  return new;
end
$$;
revoke all on function public.link_uploaded_draft_image() from public, anon, authenticated, service_role;
create trigger invitation_assets_link_draft after insert on storage.objects
  for each row execute function public.link_uploaded_draft_image();

-- Existing local-only assets are reported as unresolved. No Storage object is
-- changed by this backfill.
do $$
declare invitation public.invitations%rowtype; item record; candidate text;
begin
  for invitation in select * from public.invitations loop
    begin
      perform public.write_invitation_draft_assets(invitation.id, invitation.owner_id,
        invitation.content, invitation.theme_configuration, invitation.draft_revision);
    exception when check_violation then
      raise warning 'Invitation % has invalid or missing draft assets; unresolved references retained', invitation.id;
      delete from public.invitation_draft_assets where invitation_id = invitation.id;
      for item in
        select distinct key from public.pending_snapshot_asset_keys(
          jsonb_build_array(invitation.content, invitation.theme_configuration)) key
        union
        select distinct 'storage://' || path from public.snapshot_storage_paths(
          jsonb_build_array(invitation.content, invitation.theme_configuration)) path
      loop
        candidate := null;
        if item.key like 'storage://%' and substr(item.key, 11) ~ ('^' || invitation.owner_id::text ||
          '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
          '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
          and exists (select 1 from storage.objects where bucket_id = 'invitation-assets' and name = substr(item.key, 11)) then
          candidate := substr(item.key, 11);
        elsif item.key like 'local-image:%' then
          select name into candidate from storage.objects where bucket_id = 'invitation-assets'
            and name in (
              invitation.owner_id::text || '/' || invitation.id::text || '/' || substr(item.key, 13) || '.jpg',
              invitation.owner_id::text || '/' || invitation.id::text || '/' || substr(item.key, 13) || '.png',
              invitation.owner_id::text || '/' || invitation.id::text || '/' || substr(item.key, 13) || '.webp'
            ) order by name limit 1 for update;
        end if;
        insert into public.invitation_draft_assets(invitation_id, owner_id, asset_key, object_name, draft_revision)
          values (invitation.id, invitation.owner_id, item.key, candidate, invitation.draft_revision);
      end loop;
    end;
  end loop;
end
$$;

create or replace function public.guard_referenced_invitation_asset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.bucket_id = 'invitation-assets' and (
    exists (select 1 from public.invitation_draft_assets a where a.bucket_id = old.bucket_id and a.object_name = old.name)
    or exists (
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
