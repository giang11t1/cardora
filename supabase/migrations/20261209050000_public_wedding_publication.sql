alter table public.invitations add column published_snapshot jsonb;

create or replace function public.check_wedding_slug_available(candidate text, target_id uuid default null)
returns boolean language sql stable security definer set search_path = ''
as $$ select not exists (select 1 from public.invitations where wedding_slug = candidate and id is distinct from target_id) $$;
revoke all on function public.check_wedding_slug_available(text, uuid) from public;
grant execute on function public.check_wedding_slug_available(text, uuid) to authenticated;

create or replace function public.get_published_invitation(candidate text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('template_id', template_id, 'snapshot', published_snapshot)
  from public.invitations
  where wedding_slug = candidate and status = 'published' and published_at is not null and published_snapshot is not null
  limit 1
$$;
revoke all on function public.get_published_invitation(text) from public;
grant execute on function public.get_published_invitation(text) to anon, authenticated;

create or replace function public.publish_wedding_invitation(target_id uuid, candidate text, snapshot jsonb)
returns table(wedding_slug text, published_at timestamptz, updated_at timestamptz)
language plpgsql security invoker set search_path = ''
as $$
begin
  if char_length(candidate) not between 3 and 60 or candidate !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or candidate in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www')
    or jsonb_typeof(snapshot) <> 'object' then raise exception 'Invalid publication'; end if;
  return query update public.invitations i set wedding_slug = candidate, status = 'published', published_at = now(), published_snapshot = snapshot
    where i.id = target_id and i.owner_id = (select auth.uid())
    returning i.wedding_slug, i.published_at, i.updated_at;
end
$$;
revoke all on function public.publish_wedding_invitation(uuid,text,jsonb) from public;
grant execute on function public.publish_wedding_invitation(uuid,text,jsonb) to authenticated;

create or replace function public.unpublish_wedding_invitation(target_id uuid)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare changed boolean;
begin
  update public.invitations set status = 'draft', published_at = null, published_snapshot = null
    where id = target_id and owner_id = (select auth.uid());
  changed := found;
  return changed;
end
$$;
revoke all on function public.unpublish_wedding_invitation(uuid) from public;
grant execute on function public.unpublish_wedding_invitation(uuid) to authenticated;

create or replace function public.is_published_invitation_asset(object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.invitations i
    where i.status = 'published' and i.published_at is not null
      and strpos(i.published_snapshot::text, 'storage://' || object_name || '"') > 0
  )
$$;
revoke all on function public.is_published_invitation_asset(text) from public;
grant execute on function public.is_published_invitation_asset(text) to anon;

-- Private bucket objects become readable only while referenced by a published
-- snapshot, allowing signed URLs without making the bucket public.
create policy "Published invitation assets can be signed publicly" on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'invitation-assets' and public.is_published_invitation_asset(name)
  );
