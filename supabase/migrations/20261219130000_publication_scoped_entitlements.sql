-- Historical legacy entitlements were linked to the legacy publication by
-- 20261219100000. Keep those entitlements invitation-scoped; the publication
-- row and payment associations themselves are unchanged.
drop trigger entitlement_link_legacy_publication on public.invitation_publication_entitlements;
update public.invitation_publication_entitlements e set publication_id = null
from public.invitation_publications p where p.id = e.publication_id and p.legacy;

alter table public.invitation_publication_entitlements
  drop constraint invitation_publication_entitl_owner_id_invitation_id_source_key;
create unique index invitation_entitlement_legacy_source_idx
  on public.invitation_publication_entitlements(owner_id, invitation_id, source)
  where publication_id is null;
create unique index invitation_entitlement_publication_source_idx
  on public.invitation_publication_entitlements(publication_id, source)
  where publication_id is not null;

-- A completed payment is history, not an unresolved checkout. Continue to
-- serialize unresolved payments per source invitation until checkout is
-- made publication-aware.
drop index public.payment_orders_one_unresolved_invitation_idx;
create unique index payment_orders_one_unresolved_invitation_idx
  on public.payment_orders(invitation_id)
  where status = 'pending' or (status = 'paid' and fulfillment_status <> 'completed');

create function public.upsert_legacy_development_entitlement(p_owner uuid, p_invitation uuid, p_expires_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Trusted server required';
  end if;
  insert into public.invitation_publication_entitlements(owner_id, invitation_id, source, package_id, status, expires_at)
    values (p_owner, p_invitation, 'development', 'development-preview', 'active', p_expires_at)
  on conflict (owner_id, invitation_id, source) where publication_id is null do update set
    package_id = excluded.package_id, status = excluded.status, expires_at = excluded.expires_at;
end
$$;
revoke all on function public.upsert_legacy_development_entitlement(uuid,uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.upsert_legacy_development_entitlement(uuid,uuid,timestamptz) to service_role;

create or replace function public.invitation_paid_access(target_id uuid, target_owner uuid)
returns boolean language sql volatile security definer set search_path = '' as $$
  select not exists (
    select 1 from public.invitation_publication_entitlements e
    where e.invitation_id = target_id and e.owner_id = target_owner
      and e.source = 'payment' and e.publication_id is null
  ) or exists (
    select 1 from public.invitation_publication_entitlements e
    where e.invitation_id = target_id and e.owner_id = target_owner
      and e.source = 'payment' and e.publication_id is null
      and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
  )
$$;

create function public.publication_paid_access(target_publication uuid, target_owner uuid)
returns boolean language sql volatile security definer set search_path = '' as $$
  select exists (
    select 1 from public.invitation_publications p
    join public.invitation_publication_entitlements e on e.publication_id = p.id
      and e.invitation_id = p.invitation_id and e.owner_id = p.owner_id
    where p.id = target_publication and p.owner_id = target_owner and not p.legacy
      and e.source = 'payment'
      and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
  )
$$;
revoke all on function public.publication_paid_access(uuid,uuid) from public, anon, authenticated;
grant execute on function public.publication_paid_access(uuid,uuid) to service_role;

create or replace function public.sync_legacy_publication() returns trigger
language plpgsql security definer set search_path = '' as $$
declare legacy_id uuid; expiration timestamptz;
begin
  select id into legacy_id from public.invitation_publications where invitation_id = new.id and legacy;
  if new.status <> 'published' or new.wedding_slug is null or new.published_at is null or new.published_snapshot is null then
    if legacy_id is not null then
      update public.invitation_publications set status = 'unpublished', updated_at = clock_timestamp() where id = legacy_id;
    end if;
    return new;
  end if;
  perform public.lock_wedding_slug(new.wedding_slug);
  select expires_at into expiration from public.invitation_publication_entitlements
    where invitation_id = new.id and owner_id = new.owner_id and source = 'payment' and publication_id is null;
  if legacy_id is null then
    insert into public.invitation_publications(invitation_id, owner_id, slug, bride_name, groom_name, template_id,
      published_snapshot, theme_configuration, asset_paths, status, legacy, published_at, expires_at)
    values (new.id, new.owner_id, new.wedding_slug,
      new.published_snapshot#>>'{content,wedding,couple,bride,name}', new.published_snapshot#>>'{content,wedding,couple,groom,name}',
      coalesce(new.published_template_id, new.template_id), new.published_snapshot,
      new.published_snapshot->'theme_configuration',
      array(select distinct p from public.snapshot_storage_paths(new.published_snapshot) p order by p),
      'published', true, new.published_at, expiration)
    returning id into legacy_id;
  else
    update public.invitation_publications set slug = new.wedding_slug,
      bride_name = new.published_snapshot#>>'{content,wedding,couple,bride,name}',
      groom_name = new.published_snapshot#>>'{content,wedding,couple,groom,name}',
      template_id = coalesce(new.published_template_id, new.template_id),
      published_snapshot = new.published_snapshot, theme_configuration = new.published_snapshot->'theme_configuration',
      asset_paths = array(select distinct p from public.snapshot_storage_paths(new.published_snapshot) p order by p),
      status = 'published', published_at = new.published_at, updated_at = clock_timestamp(), expires_at = expiration
    where id = legacy_id;
  end if;
  update public.payment_orders set publication_id = legacy_id
    where invitation_id = new.id and user_id = new.owner_id and publication_id is null and wedding_slug = new.wedding_slug;
  return new;
end
$$;

create or replace function public.sync_legacy_publication_expiration() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'payment' and new.publication_id is null then
    update public.invitation_publications set expires_at = new.expires_at, updated_at = clock_timestamp()
      where invitation_id = new.invitation_id and owner_id = new.owner_id and legacy;
  end if;
  return new;
end
$$;

create or replace function public.complete_payment_fulfillment(p_order_id uuid, p_token uuid, p_snapshot jsonb, p_asset_paths text[])
returns void language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype; payment public.payment_orders%rowtype;
  attempt public.payment_fulfillment_attempts%rowtype; expected_paths text[]; submitted_paths text[]; duration interval;
begin
  select * into prep from public.payment_preparations where payment_order_id = p_order_id;
  if not found then raise no_data_found using message = 'Preparation not found'; end if;
  perform 1 from public.payment_preparation_asset_batches where preparation_id = prep.id for update;
  if not found then raise no_data_found using message = 'Protected assets not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = prep.id for update;
  select * into payment from public.payment_orders where id = p_order_id for update;
  select * into attempt from public.payment_fulfillment_attempts where token = p_token and payment_order_id = p_order_id for update;
  if not found then raise no_data_found using message = 'Fulfillment claim not found'; end if;
  if payment.fulfillment_status = 'completed' and attempt.status = 'completed' then return; end if;
  if payment.fulfillment_status <> 'processing' or attempt.status <> 'processing'
    or attempt.lease_expires_at <= clock_timestamp() then
    raise exception using errcode = '23514', message = 'Fulfillment claim is not active';
  end if;
  perform public.assert_fulfillment_ready(p_order_id);
  if p_asset_paths is null then raise exception using errcode = '22023', message = 'Asset paths are required'; end if;
  select coalesce(array_agg(distinct a.destination_path order by a.destination_path), array[]::text[])
    into expected_paths from jsonb_each_text(prep.asset_map) e
      join public.payment_fulfillment_assets a on a.token = p_token and a.source_path = e.value;
  if (select count(distinct value) from jsonb_each_text(prep.asset_map)) <> cardinality(expected_paths) then
    raise exception using errcode = '23514', message = 'Fulfillment assets are not reserved';
  end if;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into submitted_paths from unnest(p_asset_paths) p;
  if expected_paths is distinct from submitted_paths then
    raise exception using errcode = '23514', message = 'Publication assets do not match claim';
  end if;
  duration := case payment.plan_key when 'basic' then interval '90 days' when 'premium' then interval '365 days'
    when 'luxury' then interval '3 years' end;
  insert into public.invitation_publication_entitlements(owner_id, invitation_id, source, package_id, status, expires_at)
    values (payment.user_id, payment.invitation_id, 'payment', payment.plan_key, 'active', clock_timestamp() + duration)
  on conflict (owner_id, invitation_id, source) where publication_id is null do update set
    package_id = excluded.package_id, status = 'active',
    expires_at = greatest(public.invitation_publication_entitlements.expires_at, excluded.expires_at);
  perform public.publish_wedding_invitation(payment.invitation_id, payment.user_id, payment.wedding_slug, p_snapshot, p_asset_paths);
  update public.payment_fulfillment_attempts set status = 'completed', finished_at = clock_timestamp() where token = p_token;
  update public.payment_orders set fulfillment_status = 'completed', fulfilled_at = clock_timestamp() where id = p_order_id;
end
$$;

create or replace function public.guard_payment_fulfillment_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare independent boolean;
begin
  if tg_op = 'UPDATE' and old.fulfillment_status = 'completed' and
    (new.fulfillment_status <> 'completed' or new.publication_id is distinct from old.publication_id
      or new.invitation_id is distinct from old.invitation_id or new.user_id is distinct from old.user_id
      or new.plan_key is distinct from old.plan_key or new.wedding_slug is distinct from old.wedding_slug) then
    raise exception using errcode = '23514', message = 'Completed fulfillment cannot be reversed or reassigned';
  end if;
  if new.fulfillment_status <> 'completed' or (tg_op = 'UPDATE' and old.fulfillment_status = 'completed') then
    return new;
  end if;
  select not p.legacy into independent from public.invitation_publications p
    where p.id = new.publication_id and p.invitation_id = new.invitation_id and p.owner_id = new.user_id;
  if independent is true then
    if new.status <> 'paid' or new.paid_at is null or new.provider <> 'payos' or new.provider_payment_link_id is null
      or new.currency <> 'VND' or not exists (
        select 1 from public.payment_events e where e.payment_order_id = new.id and e.event_type = 'payment.verified'
      ) or exists (
        select 1 from public.payment_events e where e.payment_order_id = new.id and e.event_type in ('payment.late','payment.reconciliation')
      ) or not exists (
        select 1 from public.invitation_publications p
        join public.invitation_publication_entitlements e on e.publication_id = p.id
        where p.id = new.publication_id and p.invitation_id = new.invitation_id and p.owner_id = new.user_id
          and p.slug = new.wedding_slug and p.status = 'published'
          and e.owner_id = new.user_id and e.invitation_id = new.invitation_id
          and e.source = 'payment' and e.package_id = new.plan_key
          and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
      ) or not exists (
        select 1 from public.payment_fulfillment_attempts a
        where a.payment_order_id = new.id and a.status = 'completed'
      ) then
      raise exception using errcode = '23514', message = 'Fulfillment requires verified payment and matching publication entitlement';
    end if;
  elsif new.publication_id is null or independent is false then
    if not exists (
      select 1 from public.payment_fulfillment_attempts a
      join public.invitations i on i.id = new.invitation_id and i.owner_id = new.user_id
      where a.payment_order_id = new.id and a.status = 'completed'
        and i.status = 'published' and i.wedding_slug = new.wedding_slug
        and i.published_at is not null and i.published_snapshot is not null
    ) then raise exception using errcode = '23514', message = 'Fulfillment requires a committed publication'; end if;
  else
    raise exception using errcode = '23514', message = 'Invalid publication association';
  end if;
  return new;
end
$$;
drop trigger payment_orders_guard_fulfillment_completion on public.payment_orders;
create trigger payment_orders_guard_fulfillment_completion
before insert or update of fulfillment_status, publication_id, invitation_id, user_id, plan_key, wedding_slug on public.payment_orders
for each row execute function public.guard_payment_fulfillment_completion();

alter function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[])
  rename to publish_wedding_invitation_before_entitlement_scope;
revoke all on function public.publish_wedding_invitation_before_entitlement_scope(uuid,uuid,text,jsonb,text[])
  from public, anon, authenticated, service_role;
create function public.publish_wedding_invitation(target_id uuid, target_owner uuid, candidate text, snapshot jsonb, asset_paths text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Publishing requires the trusted server boundary';
  end if;
  if not exists (
    select 1 from public.invitation_publication_entitlements e
    where e.owner_id = target_owner and e.invitation_id = target_id and e.publication_id is null
      and e.status = 'active' and e.expires_at > now()
  ) then raise insufficient_privilege using message = 'No active legacy publishing entitlement'; end if;
  perform public.publish_wedding_invitation_before_entitlement_scope(target_id, target_owner, candidate, snapshot, asset_paths);
end
$$;
revoke all on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) to service_role;

create or replace function public.republish_wedding_invitation_before_url_lock(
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
  select * into invitation from public.invitations where id = target_id and owner_id = target_owner for update;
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
    where invitation_id = target_id and owner_id = target_owner and source = 'payment' and publication_id is null for share;
  if not found or entitlement.status <> 'active' or entitlement.expires_at <= clock_timestamp()
    or entitlement.package_id is distinct from expected_plan or expected_plan not in ('basic','premium','luxury')
    or not exists (select 1 from public.payment_orders o
      where o.invitation_id = target_id and o.user_id = target_owner and o.wedding_slug = invitation.wedding_slug
        and o.plan_key = entitlement.package_id and o.status = 'paid'
        and o.fulfillment_status = 'completed' and o.fulfilled_at is not null) then
    raise insufficient_privilege using message = 'No valid paid publication entitlement';
  end if;
  if exists (select 1 from public.invitations where wedding_slug = candidate and id <> target_id)
    or exists (select 1 from public.payment_preparations p where p.wedding_slug = candidate and p.status = 'active'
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
  update public.invitations set published_revision = expected_draft_revision where id = target_id;
  select * into invitation from public.invitations where id = target_id;
  return jsonb_build_object('slug', invitation.wedding_slug, 'previousSlug', previous_slug,
    'updatedAt', invitation.updated_at, 'draftRevision', invitation.draft_revision,
    'publishedRevision', invitation.published_revision);
end
$$;

create or replace function public.get_published_invitation(candidate text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare result jsonb;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);
  select case when public.invitation_paid_access(i.id, i.owner_id)
    then jsonb_build_object(
      'template_id', coalesce(i.published_template_id, i.template_id), 'snapshot', i.published_snapshot,
      'bilingual', exists (
        select 1 from public.invitation_publication_entitlements e
        where e.invitation_id = i.id and e.owner_id = i.owner_id and e.publication_id is null
          and e.source = 'payment' and e.package_id = 'luxury'
          and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
          and exists (
            select 1 from public.payment_orders o
            where o.invitation_id = i.id and o.user_id = i.owner_id and o.wedding_slug = i.wedding_slug
              and o.plan_key = e.package_id and o.status = 'paid' and o.fulfillment_status = 'completed'
              and o.paid_at is not null and o.fulfilled_at is not null
          )
      ))
    else jsonb_build_object('status', 'expired') end into result
  from public.invitations i
  where i.wedding_slug = candidate and i.status = 'published'
    and i.published_at is not null and i.published_snapshot is not null limit 1;
  return result;
end
$$;
