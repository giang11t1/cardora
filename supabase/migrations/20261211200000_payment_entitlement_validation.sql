alter table public.payment_preparations
  add column entitlement_version smallint check (entitlement_version is null or entitlement_version = 1);

-- Only the entitlement-validated application path calls this overload.
create function public.finalize_preparation_assets(
  p_batch_id uuid, p_user_id uuid, p_invitation_id uuid, p_plan_key text, p_slug text, p_snapshot jsonb,
  p_entitlement_version integer
)
returns public.payment_preparations language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype;
begin
  if p_entitlement_version is distinct from 1 then
    raise exception using errcode = '22023', message = 'Unsupported entitlement validation version';
  end if;
  prep := public.finalize_preparation_assets(p_batch_id, p_user_id, p_invitation_id, p_plan_key, p_slug, p_snapshot);
  update public.payment_preparations set entitlement_version = p_entitlement_version
    where id = prep.id returning * into prep;
  return prep;
end
$$;
revoke all on function public.finalize_preparation_assets(uuid,uuid,uuid,text,text,jsonb,integer) from public, anon, authenticated;
grant execute on function public.finalize_preparation_assets(uuid,uuid,uuid,text,text,jsonb,integer) to service_role;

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
    or payment.amount is distinct from case payment.plan_key
      when 'basic' then 99000 when 'premium' then 199000 when 'luxury' then 349000 end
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
revoke all on function public.claim_payment_fulfillment(uuid) from public, anon, authenticated;
grant execute on function public.claim_payment_fulfillment(uuid) to service_role;

create or replace function public.dispatch_payment_fulfillment_recovery(p_limit integer default 10)
returns setof uuid language plpgsql security definer set search_path = '' as $$
declare candidate record; counter integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 25 then
    raise exception using errcode = '22023', message = 'Invalid recovery batch size';
  end if;
  for candidate in
    select o.id from public.payment_orders o
    left join public.payment_preparations p on p.payment_order_id = o.id
    left join public.payment_fulfillment_recovery_dispatches d on d.payment_order_id = o.id
    where o.status = 'paid' and o.paid_at is not null
      and o.fulfillment_status in ('pending', 'failed', 'processing')
      and o.updated_at <= clock_timestamp() - interval '1 minute'
      and exists (select 1 from public.payment_events e where e.payment_order_id = o.id and e.event_type = 'payment.verified')
      and not exists (select 1 from public.payment_events e where e.payment_order_id = o.id and e.event_type in ('payment.reconciliation', 'payment.late'))
      and not exists (select 1 from public.payment_fulfillment_attempts a
        where a.payment_order_id = o.id and a.status = 'processing' and a.lease_expires_at > clock_timestamp())
      and not (p.entitlement_version = 1 and exists (
        select 1 from public.payment_fulfillment_attempts a
        where a.payment_order_id = o.id and a.status = 'failed' and a.failure_code = 'entitlement_invalid'
      ))
      and (d.payment_order_id is null or (d.next_attempt_at <= clock_timestamp()
        and (d.dispatch_count < 5 or d.window_started_at <= clock_timestamp() - interval '24 hours')))
    order by coalesce(d.next_attempt_at, o.updated_at), o.id
    limit p_limit for update of o skip locked
  loop
    insert into public.payment_fulfillment_recovery_dispatches(payment_order_id, window_started_at, dispatch_count, next_attempt_at)
      values (candidate.id, clock_timestamp(), 1, clock_timestamp() + interval '1 minute')
    on conflict (payment_order_id) do update set
      window_started_at = case when public.payment_fulfillment_recovery_dispatches.window_started_at <= clock_timestamp() - interval '24 hours'
        then clock_timestamp() else public.payment_fulfillment_recovery_dispatches.window_started_at end,
      dispatch_count = case when public.payment_fulfillment_recovery_dispatches.window_started_at <= clock_timestamp() - interval '24 hours'
        then 1 else public.payment_fulfillment_recovery_dispatches.dispatch_count + 1 end,
      next_attempt_at = clock_timestamp() + case
        when public.payment_fulfillment_recovery_dispatches.window_started_at <= clock_timestamp() - interval '24 hours' then interval '1 minute'
        when public.payment_fulfillment_recovery_dispatches.dispatch_count = 1 then interval '5 minutes'
        when public.payment_fulfillment_recovery_dispatches.dispatch_count = 2 then interval '15 minutes'
        else interval '60 minutes' end
    returning dispatch_count into counter;
    return next candidate.id;
  end loop;
end
$$;
revoke all on function public.dispatch_payment_fulfillment_recovery(integer) from public, anon, authenticated;
grant execute on function public.dispatch_payment_fulfillment_recovery(integer) to service_role;
