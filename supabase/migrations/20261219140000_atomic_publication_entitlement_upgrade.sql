-- The trusted server binds its current target-plan price before checkout,
-- just as create_prepared_payment_order snapshots the server's price.
alter table public.payment_orders
  add column upgrade_from_plan text check (upgrade_from_plan in ('basic', 'premium', 'luxury')),
  add column upgrade_expected_amount integer check (upgrade_expected_amount > 0),
  add column upgrade_outcome jsonb,
  add constraint payment_upgrade_authorization_check check (
    (upgrade_from_plan is null and upgrade_expected_amount is null and upgrade_outcome is null)
    or (upgrade_from_plan is not null and upgrade_expected_amount is not null
      and publication_id is not null and
      (upgrade_outcome is null or jsonb_typeof(upgrade_outcome) = 'object'))
  );

-- Authorized upgrades are independently payable; preserve the old checkout
-- serialization for all other orders.
drop index public.payment_orders_one_unresolved_invitation_idx;
create unique index payment_orders_one_unresolved_invitation_idx
  on public.payment_orders(invitation_id)
  where upgrade_from_plan is null
    and (status = 'pending' or (status = 'paid' and fulfillment_status <> 'completed'));

create function public.guard_publication_upgrade_order()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.upgrade_from_plan is not null and (
    new.upgrade_from_plan is distinct from old.upgrade_from_plan
    or new.upgrade_expected_amount is distinct from old.upgrade_expected_amount
    or new.publication_id is distinct from old.publication_id
    or new.invitation_id is distinct from old.invitation_id
    or new.user_id is distinct from old.user_id
    or new.plan_key is distinct from old.plan_key
    or new.wedding_slug is distinct from old.wedding_slug
    or (old.upgrade_outcome is not null and new.upgrade_outcome is distinct from old.upgrade_outcome)
  ) then
    raise exception using errcode = '23514', message = 'Upgrade authorization and outcome are immutable';
  end if;
  return new;
end
$$;
revoke all on function public.guard_publication_upgrade_order() from public, anon, authenticated, service_role;
create trigger payment_orders_guard_publication_upgrade
before update on public.payment_orders for each row execute function public.guard_publication_upgrade_order();

create function public.guard_upgrade_order_preparation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare is_upgrade boolean;
begin
  if new.payment_order_id is not null then
    select upgrade_from_plan is not null into is_upgrade
      from public.payment_orders where id = new.payment_order_id for update;
    if is_upgrade then
      raise exception using errcode = '23514', message = 'Upgrade payment cannot fund a publication preparation';
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.guard_upgrade_order_preparation() from public, anon, authenticated, service_role;
create trigger payment_preparations_guard_upgrade_order
before insert or update of payment_order_id on public.payment_preparations
for each row execute function public.guard_upgrade_order_preparation();

-- p_expected_amount must come from the trusted server's target-plan price,
-- not the client. Binding an already paid order is deliberately forbidden.
create function public.authorize_publication_upgrade(
  p_publication_id uuid, p_owner_id uuid, p_order_id uuid, p_expected_amount integer
) returns void language plpgsql security definer set search_path = '' as $$
declare
  pub public.invitation_publications%rowtype;
  payment public.payment_orders%rowtype;
  entitlement public.invitation_publication_entitlements%rowtype;
  ranks text[] := array['basic','premium','luxury'];
begin
  select * into pub from public.invitation_publications
    where id = p_publication_id and owner_id = p_owner_id and not legacy for update;
  if not found then raise exception using errcode = 'P0002', message = 'Publication not found'; end if;
  select * into payment from public.payment_orders where id = p_order_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Payment not found'; end if;
  select * into entitlement from public.invitation_publication_entitlements
    where publication_id = pub.id and owner_id = pub.owner_id and invitation_id = pub.invitation_id
      and source = 'payment' for update;
  if not found or not public.paid_entitlement_unexpired(entitlement.status, entitlement.expires_at, clock_timestamp())
    or pub.status <> 'published' or payment.status <> 'pending' or payment.fulfillment_status <> 'pending'
    or payment.publication_id is distinct from pub.id or payment.user_id <> pub.owner_id
    or payment.invitation_id <> pub.invitation_id or payment.wedding_slug <> pub.slug
    or payment.currency <> 'VND' or payment.upgrade_from_plan is not null
    or p_expected_amount is null or p_expected_amount <= 0 or payment.amount <> p_expected_amount
    or array_position(ranks, entitlement.package_id) is null
    or array_position(ranks, payment.plan_key) <= array_position(ranks, entitlement.package_id)
    or exists (select 1 from public.payment_preparations where payment_order_id = payment.id)
    or exists (select 1 from public.pending_publication_operations where payment_order_id = payment.id) then
    raise exception using errcode = '23514', message = 'Upgrade order is not eligible for authorization';
  end if;
  update public.payment_orders set upgrade_from_plan = entitlement.package_id,
    upgrade_expected_amount = p_expected_amount where id = payment.id;
end
$$;
revoke all on function public.authorize_publication_upgrade(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.authorize_publication_upgrade(uuid,uuid,uuid,integer) to service_role;

create function public.fulfill_publication_upgrade(p_publication_id uuid, p_owner_id uuid, p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pub public.invitation_publications%rowtype;
  payment public.payment_orders%rowtype;
  entitlement public.invitation_publication_entitlements%rowtype;
  ranks text[] := array['basic','premium','luxury'];
  duration interval;
  expiration timestamptz;
  outcome jsonb;
begin
  select * into pub from public.invitation_publications
    where id = p_publication_id and owner_id = p_owner_id and not legacy for update;
  if not found then raise exception using errcode = 'P0002', message = 'Publication not found'; end if;
  select * into payment from public.payment_orders where id = p_order_id for update;
  if not found or payment.publication_id is distinct from pub.id or payment.user_id <> pub.owner_id
    or payment.invitation_id <> pub.invitation_id or payment.wedding_slug <> pub.slug then
    raise exception using errcode = '23514', message = 'Payment does not belong to publication';
  end if;
  if payment.upgrade_outcome is not null then
    return payment.upgrade_outcome || jsonb_build_object('replayed', true);
  end if;
  if payment.fulfillment_status = 'completed' then
    return jsonb_build_object('status', 'already_fulfilled', 'publication_id', pub.id,
      'payment_order_id', payment.id, 'plan', payment.plan_key, 'replayed', true);
  end if;
  if payment.upgrade_from_plan is null or payment.upgrade_expected_amount is distinct from payment.amount
    or payment.currency <> 'VND' or payment.status <> 'paid' or payment.paid_at is null
    or payment.provider <> 'payos' or payment.provider_payment_link_id is null
    or not exists (select 1 from public.payment_events where payment_order_id = payment.id and event_type = 'payment.verified')
    or exists (select 1 from public.payment_events where payment_order_id = payment.id
      and event_type in ('payment.late', 'payment.reconciliation'))
    or exists (select 1 from public.payment_fulfillment_attempts where payment_order_id = payment.id and status = 'processing') then
    raise exception using errcode = '23514', message = 'Payment is not eligible for upgrade fulfillment';
  end if;
  select * into entitlement from public.invitation_publication_entitlements
    where publication_id = pub.id and invitation_id = pub.invitation_id and owner_id = pub.owner_id
      and source = 'payment' for update;
  if not found or pub.status <> 'published'
    or not public.paid_entitlement_unexpired(entitlement.status, entitlement.expires_at, clock_timestamp())
    or array_position(ranks, entitlement.package_id) is null
    or array_position(ranks, payment.plan_key) <= array_position(ranks, entitlement.package_id) then
    outcome := jsonb_build_object('status', 'reconciliation_required', 'publication_id', pub.id,
      'payment_order_id', payment.id, 'plan', payment.plan_key);
    perform public.record_payment_event(payment.id, 'publication-upgrade-reconciliation:' || payment.id::text, 'payment.reconciliation');
    insert into public.payment_fulfillment_attempts(payment_order_id, status, lease_expires_at, finished_at, failure_code)
      values (payment.id, 'failed', clock_timestamp(), clock_timestamp(), 'upgrade_not_applicable');
    update public.payment_orders set fulfillment_status = 'failed', upgrade_outcome = outcome where id = payment.id;
    return outcome || jsonb_build_object('replayed', false);
  end if;
  duration := case payment.plan_key when 'premium' then interval '365 days' when 'luxury' then interval '3 years' end;
  expiration := greatest(entitlement.expires_at, clock_timestamp() + duration);
  update public.invitation_publication_entitlements set package_id = payment.plan_key, expires_at = expiration
    where id = entitlement.id;
  update public.invitation_publications set expires_at = expiration, updated_at = clock_timestamp() where id = pub.id;
  insert into public.payment_fulfillment_attempts(payment_order_id, status, lease_expires_at, finished_at)
    values (payment.id, 'completed', clock_timestamp(), clock_timestamp());
  outcome := jsonb_build_object('status', 'fulfilled', 'publication_id', pub.id, 'payment_order_id', payment.id,
    'entitlement_id', entitlement.id, 'plan', payment.plan_key, 'expires_at', expiration);
  update public.payment_orders set fulfillment_status = 'completed', fulfilled_at = clock_timestamp(),
    upgrade_outcome = outcome where id = payment.id;
  return outcome || jsonb_build_object('replayed', false);
end
$$;
revoke all on function public.fulfill_publication_upgrade(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.fulfill_publication_upgrade(uuid,uuid,uuid) to service_role;
