create function public.create_pending_publication_payment_order(
  p_operation_id uuid, p_owner_id uuid, p_order_code bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  operation public.pending_publication_operations%rowtype;
  payment public.payment_orders%rowtype;
  price integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Publication checkout requires the trusted server';
  end if;
  select * into operation from public.pending_publication_operations
    where id = p_operation_id and owner_id = p_owner_id;
  if not found then raise no_data_found using message = 'Publication operation not found'; end if;
  perform 1 from public.invitations where id = operation.invitation_id and owner_id = operation.owner_id for update;
  if not found then raise no_data_found using message = 'Invitation not found'; end if;
  perform public.lock_wedding_slug(operation.slug);
  select * into operation from public.pending_publication_operations
    where id = p_operation_id and owner_id = p_owner_id for update;
  if not found then raise no_data_found using message = 'Publication operation not found'; end if;
  if operation.status <> 'reserved' or operation.expires_at <= clock_timestamp()
    or operation.publication_id is not null or operation.plan_key not in ('basic','premium','luxury')
    or not public.pending_publication_assets_ready(operation.id, operation.owner_id) then
    raise exception using errcode = '23514', message = 'Publication reservation is not ready for checkout';
  end if;
  price := case operation.plan_key when 'basic' then 129000 when 'premium' then 249000 when 'luxury' then 349000 end;
  if operation.payment_order_id is not null then
    select * into payment from public.payment_orders where id = operation.payment_order_id;
    if not found or payment.user_id <> operation.owner_id or payment.invitation_id <> operation.invitation_id
      or payment.plan_key <> operation.plan_key or payment.wedding_slug <> operation.slug
      or payment.amount <> price or payment.currency <> 'VND' or payment.upgrade_from_plan is not null
      or payment.status <> 'pending' or payment.fulfillment_status <> 'pending' then
      raise exception using errcode = '23514', message = 'Existing publication payment requires reconciliation';
    end if;
    return jsonb_build_object('order_id', payment.id, 'created', false, 'qr_code', payment.provider_qr_code);
  end if;
  if p_order_code is null or p_order_code not between 10000000000000 and 9007199254740991 then
    raise exception using errcode = '22023', message = 'Invalid provider order code';
  end if;
  insert into public.payment_orders(user_id, invitation_id, plan_key, wedding_slug, amount, provider_order_code, expires_at)
    values (operation.owner_id, operation.invitation_id, operation.plan_key, operation.slug, price, p_order_code,
      date_trunc('second', clock_timestamp()) + interval '30 minutes')
    returning * into payment;
  perform public.attach_pending_publication_order(operation.id, operation.owner_id, payment.id);
  return jsonb_build_object('order_id', payment.id, 'created', true, 'qr_code', null);
end
$$;
revoke all on function public.create_pending_publication_payment_order(uuid,uuid,bigint)
  from public, anon, authenticated;
grant execute on function public.create_pending_publication_payment_order(uuid,uuid,bigint) to service_role;

create or replace function public.prepare_pending_publication(
  p_invitation_id uuid, p_owner_id uuid, p_slug text, p_plan_key text,
  p_content_snapshot jsonb, p_theme_snapshot jsonb, p_asset_map jsonb, p_expected_updated_at timestamptz
) returns uuid language plpgsql security definer set search_path = '' as $$
declare operation_id uuid; current_revision timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Publication preparation requires the trusted server boundary';
  end if;
  if p_slug is null or char_length(p_slug) not between 3 and 60
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_slug in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www')
    or p_plan_key is null or p_plan_key not in ('basic','premium','luxury') then
    raise exception using errcode = '22023', message = 'Invalid publication slug or plan';
  end if;
  select updated_at into current_revision from public.invitations
    where id = p_invitation_id and owner_id = p_owner_id for update;
  if not found then raise no_data_found using message = 'Invitation not found for owner'; end if;
  if p_expected_updated_at is null or current_revision is distinct from p_expected_updated_at then
    raise exception using errcode = '40001', message = 'Invitation revision changed';
  end if;
  perform public.lock_wedding_slug(p_slug);

  select id into operation_id from public.pending_publication_operations
    where slug = p_slug and owner_id = p_owner_id and invitation_id = p_invitation_id
      and plan_key = p_plan_key and content_snapshot = p_content_snapshot
      and theme_snapshot = p_theme_snapshot and asset_map = p_asset_map
      and status = 'reserved' and expires_at > clock_timestamp()
    order by created_at desc limit 1 for update;
  if operation_id is not null then return operation_id; end if;

  if exists (select 1 from public.invitations where wedding_slug = p_slug)
    or exists (select 1 from public.invitation_publications where slug = p_slug)
    or exists (select 1 from public.payment_preparations p where p.wedding_slug = p_slug and p.status = 'active'
      and (p.payment_order_id is not null or p.expires_at > clock_timestamp()))
    or exists (select 1 from public.pending_publication_operations where slug = p_slug and status = 'reserved') then
    raise unique_violation using message = 'Wedding slug is reserved or in use';
  end if;
  insert into public.pending_publication_operations(invitation_id, owner_id, slug, plan_key, content_snapshot, theme_snapshot, asset_map)
    values (p_invitation_id, p_owner_id, p_slug, p_plan_key, p_content_snapshot, p_theme_snapshot, p_asset_map)
    returning id into operation_id;
  return operation_id;
end
$$;
revoke all on function public.prepare_pending_publication(uuid,uuid,text,text,jsonb,jsonb,jsonb,timestamptz)
  from public, anon, authenticated;
grant execute on function public.prepare_pending_publication(uuid,uuid,text,text,jsonb,jsonb,jsonb,timestamptz)
  to service_role;

create function public.guard_bilingual_publication_entitlement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare expected_bilingual boolean;
begin
  expected_bilingual := coalesce(new.content_snapshot @> '{"bilingual":true}'::jsonb, false);
  if expected_bilingual and new.plan_key <> 'luxury' then
    raise exception using errcode = '23514', message = 'Bilingual publications require Luxury';
  end if;
  return new;
end
$$;
revoke all on function public.guard_bilingual_publication_entitlement() from public, anon, authenticated, service_role;
create trigger pending_publication_require_luxury_for_bilingual
before insert or update of content_snapshot, plan_key on public.pending_publication_operations
for each row execute function public.guard_bilingual_publication_entitlement();

create function public.guard_bilingual_publication_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  operation public.pending_publication_operations%rowtype;
  expected_bilingual boolean;
begin
  if new.legacy then return new; end if;
  select * into operation from public.pending_publication_operations where publication_id = new.id;
  if not found then return new; end if;
  expected_bilingual := coalesce(operation.content_snapshot @> '{"bilingual":true}'::jsonb, false);
  if expected_bilingual and operation.plan_key <> 'luxury' then
    raise exception using errcode = '23514', message = 'Bilingual publications require Luxury';
  end if;
  if coalesce(new.published_snapshot @> '{"bilingual":true}'::jsonb, false) is distinct from expected_bilingual then
    raise exception using errcode = '23514', message = 'Published bilingual snapshot does not match its operation';
  end if;
  return new;
end
$$;
revoke all on function public.guard_bilingual_publication_snapshot() from public, anon, authenticated, service_role;
create trigger publication_bilingual_snapshot_matches_operation
before insert on public.invitation_publications
for each row execute function public.guard_bilingual_publication_snapshot();

create function public.create_publication_upgrade_payment_order(
  p_publication_id uuid, p_owner_id uuid, p_target_plan text, p_order_code bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pub public.invitation_publications%rowtype;
  entitlement public.invitation_publication_entitlements%rowtype;
  payment public.payment_orders%rowtype;
  current_price integer;
  target_price integer;
  amount_due integer;
  ranks text[] := array['basic','premium','luxury'];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Publication upgrade checkout requires the trusted server';
  end if;
  if p_target_plan is null or p_target_plan not in ('basic','premium','luxury') then
    raise exception using errcode = '22023', message = 'Invalid target plan';
  end if;
  select * into pub from public.invitation_publications
    where id = p_publication_id and owner_id = p_owner_id and not legacy for update;
  if not found then raise no_data_found using message = 'Publication not found for owner'; end if;
  select * into entitlement from public.invitation_publication_entitlements
    where publication_id = pub.id and invitation_id = pub.invitation_id and owner_id = pub.owner_id
      and source = 'payment' for update;
  if not found or pub.status <> 'published'
    or not public.paid_entitlement_unexpired(entitlement.status, entitlement.expires_at, clock_timestamp())
    or array_position(ranks, entitlement.package_id) is null
    or array_position(ranks, p_target_plan) <= array_position(ranks, entitlement.package_id) then
    raise exception using errcode = '23514', message = 'Publication is not eligible for an upgrade';
  end if;
  current_price := case entitlement.package_id when 'basic' then 129000 when 'premium' then 249000 when 'luxury' then 349000 end;
  target_price := case p_target_plan when 'basic' then 129000 when 'premium' then 249000 when 'luxury' then 349000 end;
  amount_due := target_price - current_price;

  select * into payment from public.payment_orders
    where publication_id = pub.id and upgrade_from_plan is not null
      and fulfillment_status <> 'completed' and status in ('pending','paid')
    order by created_at desc limit 1 for update;
  if found then
    if payment.status = 'pending' and payment.fulfillment_status = 'pending'
      and payment.plan_key = p_target_plan and payment.upgrade_from_plan = entitlement.package_id
      and payment.amount = amount_due then
      return jsonb_build_object('order_id', payment.id, 'created', false, 'qr_code', payment.provider_qr_code);
    end if;
    raise exception using errcode = '23514', message = 'An existing publication upgrade requires reconciliation';
  end if;
  if p_order_code is null or p_order_code not between 10000000000000 and 9007199254740991 then
    raise exception using errcode = '22023', message = 'Invalid provider order code';
  end if;
  insert into public.payment_orders(user_id, invitation_id, publication_id, plan_key, wedding_slug,
      amount, provider_order_code, expires_at)
    values (pub.owner_id, pub.invitation_id, pub.id, p_target_plan, pub.slug, amount_due, p_order_code,
      date_trunc('second', clock_timestamp()) + interval '30 minutes')
    returning * into payment;
  perform public.authorize_publication_upgrade(pub.id, pub.owner_id, payment.id, amount_due);
  return jsonb_build_object('order_id', payment.id, 'created', true, 'qr_code', null);
end
$$;
revoke all on function public.create_publication_upgrade_payment_order(uuid,uuid,text,bigint)
  from public, anon, authenticated;
grant execute on function public.create_publication_upgrade_payment_order(uuid,uuid,text,bigint)
  to service_role;

create or replace function public.cancel_verified_payment_order(
  p_order_id uuid, p_user_id uuid, p_order_code bigint, p_link_id text, p_amount integer,
  p_provider_status text, p_amount_paid integer, p_event_key text
) returns public.payment_orders language plpgsql security definer set search_path = '' as $$
declare
  payment public.payment_orders%rowtype;
  prep public.payment_preparations%rowtype;
  operation public.pending_publication_operations%rowtype;
  pub public.invitation_publications%rowtype;
  target_status text;
  v_event_type text;
begin
  if p_provider_status is null or p_provider_status not in ('CANCELLED','EXPIRED')
    or p_amount_paid is distinct from 0 or p_link_id is null or length(btrim(p_link_id)) = 0
    or p_order_code is null or p_amount is null
    or p_event_key is null or length(btrim(p_event_key)) not between 1 and 255 then
    raise exception using errcode = '22023', message = 'Invalid verified cancellation evidence';
  end if;
  target_status := case p_provider_status when 'CANCELLED' then 'cancelled' else 'expired' end;
  v_event_type := 'payment.' || target_status;
  select * into payment from public.payment_orders where id = p_order_id and user_id = p_user_id;
  if not found then raise no_data_found using message = 'Payment order not found'; end if;

  select * into operation from public.pending_publication_operations where payment_order_id = p_order_id;
  if found then
    perform 1 from public.invitations where id = operation.invitation_id and owner_id = operation.owner_id for update;
    perform public.lock_wedding_slug(operation.slug);
    select * into operation from public.pending_publication_operations where id = operation.id for update;
    select * into payment from public.payment_orders where id = p_order_id and user_id = p_user_id for update;
    if not found or operation.owner_id <> p_user_id then raise no_data_found using message = 'Payment order not found'; end if;
    if payment.provider <> 'payos' or payment.provider_order_code is distinct from p_order_code
      or payment.provider_payment_link_id is distinct from p_link_id or payment.amount is distinct from p_amount
      or payment.invitation_id <> operation.invitation_id or payment.plan_key <> operation.plan_key
      or payment.wedding_slug <> operation.slug
      or operation.publication_id is not null then
      raise exception using errcode = '22023', message = 'Cancellation evidence does not match operation';
    end if;
    if payment.status = target_status and operation.status = 'released'
      and exists (select 1 from public.payment_events e where e.payment_order_id = payment.id
        and e.provider_event_key = p_event_key and e.event_type = v_event_type) then
      return payment;
    end if;
    if payment.fulfillment_status <> 'pending' or payment.paid_at is not null or payment.fulfilled_at is not null
      or exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type = 'payment.verified') then
      raise exception using errcode = '23514', message = 'Paid or fulfilled order cannot be cancelled';
    end if;
    if payment.status <> 'pending' or operation.status <> 'reserved' then
      raise exception using errcode = '23514', message = 'Order is not pending';
    end if;
    perform public.record_payment_event(payment.id, p_event_key, v_event_type);
    update public.payment_orders set status = target_status where id = payment.id returning * into payment;
    update public.pending_publication_operations set status = 'released' where id = operation.id;
    return payment;
  end if;

  if payment.upgrade_from_plan is not null then
    select * into pub from public.invitation_publications
      where id = payment.publication_id and owner_id = p_user_id and not legacy for update;
    if not found then raise no_data_found using message = 'Publication not found'; end if;
    select * into payment from public.payment_orders where id = p_order_id and user_id = p_user_id for update;
    if payment.provider <> 'payos' or payment.provider_order_code is distinct from p_order_code
      or payment.provider_payment_link_id is distinct from p_link_id or payment.amount is distinct from p_amount
      or payment.invitation_id <> pub.invitation_id or payment.wedding_slug <> pub.slug then
      raise exception using errcode = '22023', message = 'Cancellation evidence does not match order';
    end if;
    if payment.status = target_status and exists (select 1 from public.payment_events e
      where e.payment_order_id = payment.id and e.provider_event_key = p_event_key and e.event_type = v_event_type) then
      return payment;
    end if;
    if payment.status <> 'pending' or payment.fulfillment_status <> 'pending'
      or payment.paid_at is not null or payment.fulfilled_at is not null
      or exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type = 'payment.verified') then
      raise exception using errcode = '23514', message = 'Paid or fulfilled order cannot be cancelled';
    end if;
    perform public.record_payment_event(payment.id, p_event_key, v_event_type);
    update public.payment_orders set status = target_status where id = payment.id returning * into payment;
    return payment;
  end if;

  select * into prep from public.payment_preparations where payment_order_id = p_order_id and user_id = p_user_id;
  if not found then raise no_data_found using message = 'Prepared order not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations
    where payment_order_id = p_order_id and user_id = p_user_id for update;
  select * into payment from public.payment_orders where id = p_order_id and user_id = p_user_id for update;
  if not found or payment.provider <> 'payos' or payment.provider_order_code is distinct from p_order_code
    or payment.provider_payment_link_id is distinct from p_link_id or payment.amount is distinct from p_amount
    or payment.invitation_id <> prep.invitation_id or payment.plan_key <> prep.plan_key
    or payment.wedding_slug <> prep.wedding_slug then
    raise exception using errcode = '22023', message = 'Cancellation evidence does not match preparation';
  end if;
  if payment.status = target_status and prep.status = 'released'
    and exists (select 1 from public.payment_events e where e.payment_order_id = payment.id
      and e.provider_event_key = p_event_key and e.event_type = v_event_type) then
    return payment;
  end if;
  if payment.fulfillment_status <> 'pending' or payment.paid_at is not null or payment.fulfilled_at is not null
    or exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type = 'payment.verified') then
    raise exception using errcode = '23514', message = 'Paid or fulfilled order cannot be cancelled';
  end if;
  if payment.status <> 'pending' or prep.status <> 'active' then
    raise exception using errcode = '23514', message = 'Order is not eligible for cancellation';
  end if;
  perform public.record_payment_event(payment.id, p_event_key, v_event_type);
  update public.payment_orders set status = target_status where id = payment.id returning * into payment;
  update public.payment_preparations set status = 'released', updated_at = clock_timestamp() where id = prep.id;
  return payment;
end
$$;
revoke all on function public.cancel_verified_payment_order(uuid,uuid,bigint,text,integer,text,integer,text)
  from public, anon, authenticated;
grant execute on function public.cancel_verified_payment_order(uuid,uuid,bigint,text,integer,text,integer,text)
  to service_role;
