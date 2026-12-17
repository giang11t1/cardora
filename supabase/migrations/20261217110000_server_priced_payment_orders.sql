-- The trusted application supplies the current price only when creating an order.
-- An attached order always retains its original price.
create function public.create_prepared_payment_order(
  p_preparation_id uuid, p_user_id uuid, p_order_code bigint, p_amount integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  prep public.payment_preparations%rowtype;
  batch public.payment_preparation_asset_batches%rowtype;
  payment public.payment_orders%rowtype;
begin
  select * into batch from public.payment_preparation_asset_batches
    where preparation_id = p_preparation_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Protected preparation not found'; end if;
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id;
  if not found then raise exception using errcode = 'P0002', message = 'Preparation not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id for update;
  if prep.status <> 'active' or batch.status <> 'ready'
    or batch.user_id <> prep.user_id or batch.invitation_id <> prep.invitation_id
    or batch.asset_map <> prep.asset_map then
    raise exception using errcode = '23514', message = 'Preparation is not active';
  end if;
  if exists (select 1 from public.invitations where wedding_slug = prep.wedding_slug and id <> prep.invitation_id)
    or exists (select 1 from jsonb_each_text(prep.asset_map) e
      where not exists (select 1 from storage.objects o where o.bucket_id = 'payment-preparation-assets' and o.name = e.value)) then
    raise exception using errcode = '23514', message = 'Preparation assets or reservation are invalid';
  end if;
  if prep.payment_order_id is not null then
    select * into payment from public.payment_orders where id = prep.payment_order_id;
    if not found or payment.user_id <> prep.user_id or payment.invitation_id <> prep.invitation_id
      or payment.plan_key <> prep.plan_key or payment.wedding_slug <> prep.wedding_slug
      or payment.currency <> 'VND' then
      raise exception using errcode = '23514', message = 'Order does not match preparation';
    end if;
    return jsonb_build_object('order_id', payment.id, 'created', false, 'qr_code', payment.provider_qr_code);
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception using errcode = '22023', message = 'Invalid server price';
  end if;
  if prep.expires_at <= clock_timestamp() then
    raise exception using errcode = '23514', message = 'Preparation expired';
  end if;
  insert into public.payment_orders(user_id, invitation_id, plan_key, wedding_slug, amount, provider_order_code, expires_at)
    values (prep.user_id, prep.invitation_id, prep.plan_key, prep.wedding_slug, p_amount, p_order_code,
      date_trunc('second', clock_timestamp()) + interval '30 minutes') returning * into payment;
  perform public.attach_payment_preparation(prep.id, p_user_id, payment.id);
  return jsonb_build_object('order_id', payment.id, 'created', true, 'qr_code', null);
end
$$;
revoke all on function public.create_prepared_payment_order(uuid,uuid,bigint,integer) from public, anon, authenticated;
grant execute on function public.create_prepared_payment_order(uuid,uuid,bigint,integer) to service_role;
revoke all on function public.create_prepared_payment_order(uuid,uuid,bigint) from public, anon, authenticated, service_role;

create function public.guard_payment_order_price()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.amount is distinct from old.amount or new.currency is distinct from old.currency then
    raise exception using errcode = '23514', message = 'Payment order price is immutable';
  end if;
  return new;
end
$$;
revoke all on function public.guard_payment_order_price() from public, anon, authenticated, service_role;
create trigger payment_orders_guard_price before update of amount, currency on public.payment_orders
for each row execute function public.guard_payment_order_price();

-- Verification compares the provider amount with the immutable order amount.
create or replace function public.assert_fulfillment_ready(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare payment public.payment_orders%rowtype; prep public.payment_preparations%rowtype;
  batch public.payment_preparation_asset_batches%rowtype;
begin
  select * into payment from public.payment_orders where id = p_order_id;
  if not found then raise no_data_found using message = 'Payment order not found'; end if;
  select * into prep from public.payment_preparations where payment_order_id = payment.id;
  if not found then raise exception using errcode = '23514', message = 'Preparation not found'; end if;
  select * into batch from public.payment_preparation_asset_batches where preparation_id = prep.id;
  if batch.id is null or batch.status <> 'ready' or batch.user_id <> payment.user_id
    or batch.invitation_id <> payment.invitation_id or batch.asset_map is distinct from prep.asset_map
    or prep.user_id <> payment.user_id or prep.invitation_id <> payment.invitation_id
    or prep.plan_key <> payment.plan_key or prep.wedding_slug <> payment.wedding_slug
    or prep.content_snapshot->>'id' is distinct from payment.invitation_id::text
    or prep.content_snapshot->>'owner_id' is distinct from payment.user_id::text
    or jsonb_typeof(prep.content_snapshot->'content') is distinct from 'object'
    or jsonb_typeof(prep.content_snapshot->'theme_configuration') is distinct from 'object'
    or prep.status <> 'active' or payment.status <> 'paid' or payment.paid_at is null
    or payment.provider <> 'payos' or payment.provider_payment_link_id is null
    or payment.currency <> 'VND'
    or not exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type = 'payment.verified')
    or exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type in ('payment.reconciliation', 'payment.late'))
    or not exists (select 1 from public.invitations i where i.id = payment.invitation_id and i.owner_id = payment.user_id)
    or exists (select 1 from public.invitations i where i.wedding_slug = payment.wedding_slug and i.id <> payment.invitation_id)
    or exists (select 1 from jsonb_each(prep.asset_map) e
      where jsonb_typeof(e.value) <> 'string'
        or e.value #>> '{}' not like batch.id::text || '/' || payment.user_id::text || '/' || payment.invitation_id::text || '/%'
        or not exists (select 1 from storage.objects o where o.bucket_id = 'payment-preparation-assets' and o.name = e.value #>> '{}')) then
    raise exception using errcode = '23514', message = 'Payment is not eligible for fulfillment';
  end if;
end
$$;

create or replace function public.claim_payment_fulfillment(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype; payment public.payment_orders%rowtype;
  attempt public.payment_fulfillment_attempts%rowtype;
begin
  select * into prep from public.payment_preparations where payment_order_id = p_order_id;
  if not found then raise no_data_found using message = 'Preparation not found'; end if;
  perform 1 from public.payment_preparation_asset_batches where preparation_id = prep.id for update;
  if not found then raise no_data_found using message = 'Protected assets not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = prep.id for update;
  select * into payment from public.payment_orders where id = p_order_id for update;
  if not found then raise no_data_found using message = 'Payment order not found'; end if;
  if payment.fulfillment_status = 'completed' then return jsonb_build_object('status', 'completed'); end if;
  if prep.entitlement_version = 1 and exists (
    select 1 from public.payment_fulfillment_attempts a
    where a.payment_order_id = p_order_id and a.status = 'failed' and a.failure_code = 'entitlement_invalid'
  ) then
    return jsonb_build_object('status', 'blocked');
  end if;
  select * into attempt from public.payment_fulfillment_attempts
    where payment_order_id = p_order_id and status = 'processing' for update;
  if found and attempt.lease_expires_at > clock_timestamp() then
    return jsonb_build_object('status', 'processing');
  end if;
  if found then
    update public.payment_fulfillment_attempts set status = 'abandoned', finished_at = clock_timestamp() where token = attempt.token;
  end if;
  if prep.entitlement_version = 1 and payment.status = 'paid' and payment.paid_at is not null and (
    payment.user_id is distinct from prep.user_id or payment.invitation_id is distinct from prep.invitation_id
    or payment.plan_key is distinct from prep.plan_key or payment.wedding_slug is distinct from prep.wedding_slug
    or payment.currency is distinct from 'VND'
    or prep.content_snapshot->>'id' is distinct from payment.invitation_id::text
    or prep.content_snapshot->>'owner_id' is distinct from payment.user_id::text
    or jsonb_typeof(prep.content_snapshot->'content') is distinct from 'object'
    or jsonb_typeof(prep.content_snapshot->'theme_configuration') is distinct from 'object'
    or not exists (select 1 from public.invitations i where i.id = payment.invitation_id and i.owner_id = payment.user_id)
  ) then
    insert into public.payment_fulfillment_attempts(payment_order_id, status, lease_expires_at, failure_code, finished_at)
      values (p_order_id, 'failed', clock_timestamp(), 'entitlement_invalid', clock_timestamp());
    update public.payment_orders set fulfillment_status = 'failed' where id = p_order_id;
    return jsonb_build_object('status', 'blocked');
  end if;
  perform public.assert_fulfillment_ready(p_order_id);
  insert into public.payment_fulfillment_attempts(payment_order_id, status, lease_expires_at)
    values (p_order_id, 'processing', clock_timestamp() + interval '5 minutes') returning * into attempt;
  update public.payment_orders set fulfillment_status = 'processing' where id = p_order_id;
  return jsonb_build_object('status', 'claimed', 'token', attempt.token, 'lease_expires_at', attempt.lease_expires_at, 'preparation_id', prep.id);
end
$$;
