-- Draft revisions do not advance when only the public snapshot changes.
alter table public.invitations
  add column draft_revision timestamptz not null default clock_timestamp(),
  add column published_revision timestamptz,
  add column published_template_id text;
update public.invitations set draft_revision = updated_at,
  published_template_id = case when status = 'published' then template_id end;

-- Existing paid snapshots may predate the latest draft. Never mark them clean
-- merely because the invitation has already been published.
update public.invitations i set published_revision = (p.content_snapshot->>'updated_at')::timestamptz
from public.payment_preparations p join public.payment_orders o on o.id = p.payment_order_id
where p.invitation_id = i.id and p.user_id = i.owner_id
  and o.status = 'paid' and o.fulfillment_status = 'completed'
  and i.status = 'published' and i.wedding_slug = o.wedding_slug;

create function public.track_invitation_publication_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare paid_revision timestamptz;
begin
  if tg_op = 'INSERT' then
    new.draft_revision := new.updated_at;
    return new;
  end if;
  if row(new.template_id, new.title, new.content, new.theme_configuration)
    is distinct from row(old.template_id, old.title, old.content, old.theme_configuration) then
    new.draft_revision := new.updated_at;
  end if;
  if new.published_snapshot is distinct from old.published_snapshot
    or new.published_at is distinct from old.published_at then
    select (p.content_snapshot->>'updated_at')::timestamptz into paid_revision
      from public.payment_preparations p join public.payment_orders o on o.id = p.payment_order_id
      where p.invitation_id = new.id and p.user_id = new.owner_id
        and o.status = 'paid' and o.fulfillment_status = 'processing'
        and o.wedding_slug = new.wedding_slug limit 1;
    new.published_revision := case when paid_revision = old.updated_at then new.draft_revision
      else coalesce(paid_revision, new.draft_revision) end;
    select p.content_snapshot->>'template_id' into new.published_template_id
      from public.payment_preparations p join public.payment_orders o on o.id = p.payment_order_id
      where p.invitation_id = new.id and p.user_id = new.owner_id
        and o.status = 'paid' and o.fulfillment_status = 'processing'
        and o.wedding_slug = new.wedding_slug limit 1;
    new.published_template_id := coalesce(new.published_template_id, new.template_id);
  end if;
  if new.published_snapshot is null then new.published_revision := null; end if;
  return new;
end
$$;
revoke all on function public.track_invitation_publication_revision() from public, anon, authenticated;
create trigger invitations_track_publication_revision before insert or update on public.invitations
for each row execute function public.track_invitation_publication_revision();

-- Reserve immutable destinations before copying editor assets. Browser clients
-- cannot substitute bytes between validation and publication, or afterwards.
create table public.invitation_republication_assets (
  object_name text primary key,
  invitation_id uuid not null,
  owner_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (invitation_id, owner_id) references public.invitations(id, owner_id) on delete cascade,
  check (object_name ~ ('^' || owner_id::text || '/' || invitation_id::text ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$'))
);
alter table public.invitation_republication_assets enable row level security;
revoke all on public.invitation_republication_assets from public, anon, authenticated;
grant all on public.invitation_republication_assets to service_role;

create function public.is_republication_asset(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.invitation_republication_assets where object_name = p_name)
$$;
revoke all on function public.is_republication_asset(text) from public, anon;
grant execute on function public.is_republication_asset(text) to authenticated;
create policy "Protect republication assets from client inserts" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'invitation-assets' or not public.is_republication_asset(name));
create policy "Protect republication assets from client updates" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'invitation-assets' or not public.is_republication_asset(name))
  with check (bucket_id <> 'invitation-assets' or not public.is_republication_asset(name));
create policy "Protect republication assets from client deletes" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'invitation-assets' or not public.is_republication_asset(name));

-- This is separate from payment fulfillment: the paid preparation and its
-- revision lock remain untouched. Publication, slug and asset grants commit
-- together, after locking the exact draft and existing paid entitlement.
create function public.republish_wedding_invitation(
  target_id uuid, target_owner uuid, candidate text, snapshot jsonb, asset_paths text[],
  expected_updated_at timestamptz, expected_draft_revision timestamptz, expected_plan text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare invitation public.invitations%rowtype; entitlement public.invitation_publication_entitlements%rowtype;
  previous_slug text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Republication requires the trusted server boundary';
  end if;
  if candidate is null or char_length(candidate) not between 3 and 60
    or candidate !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or candidate in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www') then
    raise exception using errcode = '22023', message = 'Invalid wedding slug';
  end if;
  perform public.lock_wedding_slug(candidate);
  select * into invitation from public.invitations
    where id = target_id and owner_id = target_owner for update;
  if not found then raise no_data_found using message = 'Invitation not found for owner'; end if;
  if invitation.updated_at is distinct from expected_updated_at
    or invitation.draft_revision is distinct from expected_draft_revision then
    raise exception using errcode = '40001', message = 'Invitation revision changed';
  end if;
  if invitation.status <> 'published' or invitation.published_snapshot is null then
    raise exception using errcode = '23514', message = 'Initial paid publication must complete first';
  end if;
  if exists (select 1 from public.payment_orders o where o.invitation_id = target_id and o.user_id = target_owner
    and o.status = 'paid' and o.fulfillment_status <> 'completed') then
    raise exception using errcode = '40001', message = 'Payment fulfillment must finish before republication';
  end if;
  select * into entitlement from public.invitation_publication_entitlements
    where invitation_id = target_id and owner_id = target_owner and source = 'payment' for share;
  if not found or entitlement.status <> 'active' or entitlement.expires_at <= clock_timestamp()
    or entitlement.package_id is distinct from expected_plan
    or expected_plan not in ('basic','premium','luxury')
    or not exists (select 1 from public.payment_orders o
      where o.invitation_id = target_id and o.user_id = target_owner
        and o.plan_key = entitlement.package_id and o.status = 'paid'
        and o.fulfillment_status = 'completed' and o.fulfilled_at is not null) then
    raise insufficient_privilege using message = 'No valid paid publication entitlement';
  end if;
  if exists (select 1 from public.invitations where wedding_slug = candidate and id <> target_id)
    or exists (select 1 from public.payment_preparations p
      where p.wedding_slug = candidate and p.status = 'active'
        and (p.payment_order_id is not null or p.expires_at > clock_timestamp())
        and (p.invitation_id <> target_id or p.user_id <> target_owner)) then
    raise unique_violation using message = 'Wedding slug is already reserved or in use';
  end if;
  if asset_paths is null or exists (select 1 from unnest(asset_paths) p
    where not exists (select 1 from public.invitation_republication_assets a
      where a.object_name = p and a.invitation_id = target_id and a.owner_id = target_owner)) then
    raise exception using errcode = '22023', message = 'Republication assets must be protected';
  end if;
  previous_slug := invitation.wedding_slug;
  perform public.publish_wedding_invitation(target_id, target_owner, candidate, snapshot, asset_paths);
  if entitlement.expires_at <= clock_timestamp() then
    raise insufficient_privilege using message = 'Paid publication entitlement expired';
  end if;
  -- The wrapper knows this snapshot was built from the locked current draft.
  update public.invitations set published_revision = expected_draft_revision where id = target_id;
  select * into invitation from public.invitations where id = target_id;
  return jsonb_build_object('slug', invitation.wedding_slug, 'previousSlug', previous_slug,
    'updatedAt', invitation.updated_at, 'draftRevision', invitation.draft_revision,
    'publishedRevision', invitation.published_revision);
end
$$;
revoke all on function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  to service_role;

create or replace function public.get_published_invitation(candidate text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare result jsonb;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);
  select case when public.invitation_paid_access(i.id, i.owner_id)
    then jsonb_build_object('template_id', coalesce(i.published_template_id, i.template_id), 'snapshot', i.published_snapshot)
    else jsonb_build_object('status', 'expired') end into result
  from public.invitations i
  where i.wedding_slug = candidate and i.status = 'published'
    and i.published_at is not null and i.published_snapshot is not null limit 1;
  return result;
end
$$;
