-- Caller must independently verify a final payOS response, including the total
-- amount paid, before passing its evidence to this service-role-only RPC.
create function public.cancel_verified_payment_order(
  p_order_id uuid,
  p_user_id uuid,
  p_order_code bigint,
  p_link_id text,
  p_amount integer,
  p_provider_status text,
  p_amount_paid integer,
  p_event_key text
)
returns public.payment_orders language plpgsql security definer set search_path = '' as $$
declare
  prep public.payment_preparations%rowtype;
  payment public.payment_orders%rowtype;
  target_status text;
  cancellation_event_type text;
begin
  if p_provider_status is null or p_provider_status not in ('CANCELLED', 'EXPIRED')
    or p_amount_paid is distinct from 0
    or p_link_id is null or length(btrim(p_link_id)) = 0
    or p_order_code is null or p_amount is null
    or p_event_key is null or length(btrim(p_event_key)) not between 1 and 255 then
    raise exception using errcode = '22023', message = 'Invalid verified cancellation evidence';
  end if;
  target_status := case p_provider_status when 'CANCELLED' then 'cancelled' else 'expired' end;
  cancellation_event_type := 'payment.' || target_status;

  select * into prep from public.payment_preparations
    where payment_order_id = p_order_id and user_id = p_user_id;
  if not found then raise no_data_found using message = 'Prepared order not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations
    where payment_order_id = p_order_id and user_id = p_user_id for update;
  if not found then raise no_data_found using message = 'Prepared order not found'; end if;
  select * into payment from public.payment_orders where id = p_order_id and user_id = p_user_id for update;
  if not found then raise no_data_found using message = 'Prepared order not found'; end if;
  if payment.provider <> 'payos' or payment.provider_order_code is distinct from p_order_code
    or payment.provider_payment_link_id is distinct from p_link_id or payment.amount is distinct from p_amount
    or payment.invitation_id <> prep.invitation_id or payment.user_id <> prep.user_id
    or payment.plan_key <> prep.plan_key or payment.wedding_slug <> prep.wedding_slug then
    raise exception using errcode = '22023', message = 'Cancellation evidence does not match order';
  end if;
  if payment.fulfillment_status <> 'pending' or payment.paid_at is not null or payment.fulfilled_at is not null
    or exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type = 'payment.verified') then
    raise exception using errcode = '23514', message = 'Paid or fulfilled order cannot be cancelled';
  end if;
  if payment.status = target_status and prep.status = 'released' then
    if not exists (select 1 from public.payment_events e where e.payment_order_id = payment.id
      and e.provider_event_key = p_event_key and e.event_type = cancellation_event_type) then
      raise exception using errcode = '23514', message = 'Cancellation evidence does not match prior event';
    end if;
    return payment;
  end if;
  if payment.status <> 'pending' or prep.status <> 'active' then
    raise exception using errcode = '23514', message = 'Order is not eligible for cancellation';
  end if;
  perform public.record_payment_event(payment.id, p_event_key, cancellation_event_type);
  update public.payment_orders set status = target_status where id = payment.id returning * into payment;
  update public.payment_preparations set status = 'released', updated_at = now() where id = prep.id;
  return payment;
end
$$;
revoke all on function public.cancel_verified_payment_order(uuid,uuid,bigint,text,integer,text,integer,text)
  from public, anon, authenticated;
grant execute on function public.cancel_verified_payment_order(uuid,uuid,bigint,text,integer,text,integer,text)
  to service_role;

-- A verified payment cannot revive a terminal order after its slug was released.
create or replace function public.record_verified_payment(
  p_order_code bigint, p_link_id text, p_amount integer, p_paid_at timestamptz, p_event_key text
)
returns public.payment_orders language plpgsql security definer set search_path = '' as $$
declare payment public.payment_orders%rowtype;
begin
  select * into payment from public.payment_orders
    where provider = 'payos' and provider_order_code = p_order_code for update;
  if not found then raise exception using errcode = 'P0002', message = 'Payment order not found'; end if;
  if p_link_id is null or p_amount is null or p_paid_at is null
    or payment.provider_payment_link_id is distinct from p_link_id
    or payment.amount is distinct from p_amount then
    raise exception using errcode = '22023', message = 'Verified payment does not match the order';
  end if;
  if payment.status not in ('pending', 'paid') then
    raise exception using errcode = '23514', message = 'Terminal order requires manual payment reconciliation';
  end if;
  perform public.record_payment_event(payment.id, p_event_key, 'payment.verified');
  if payment.status = 'pending' then
    update public.payment_orders set status = 'paid', paid_at = p_paid_at
      where id = payment.id returning * into payment;
  end if;
  return payment;
end
$$;
