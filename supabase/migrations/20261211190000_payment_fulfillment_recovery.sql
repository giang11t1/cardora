create table public.payment_fulfillment_recovery_dispatches (
  payment_order_id uuid primary key references public.payment_orders(id) on delete restrict,
  window_started_at timestamptz not null,
  dispatch_count integer not null check (dispatch_count between 1 and 5),
  next_attempt_at timestamptz not null
);
alter table public.payment_fulfillment_recovery_dispatches enable row level security;
revoke all on public.payment_fulfillment_recovery_dispatches from public, anon, authenticated, service_role;

-- This is a dispatch lease, not a fulfillment claim. The existing claim RPC
-- serializes workers and reclaims abandoned publication attempts.
create function public.dispatch_payment_fulfillment_recovery(p_limit integer default 10)
returns setof uuid language plpgsql security definer set search_path = '' as $$
declare candidate record; counter integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 25 then
    raise exception using errcode = '22023', message = 'Invalid recovery batch size';
  end if;
  for candidate in
    select o.id from public.payment_orders o
    left join public.payment_fulfillment_recovery_dispatches d on d.payment_order_id = o.id
    where o.status = 'paid' and o.paid_at is not null
      and o.fulfillment_status in ('pending', 'failed', 'processing')
      and o.updated_at <= clock_timestamp() - interval '1 minute'
      and exists (select 1 from public.payment_events e where e.payment_order_id = o.id and e.event_type = 'payment.verified')
      and not exists (select 1 from public.payment_events e where e.payment_order_id = o.id and e.event_type in ('payment.reconciliation', 'payment.late'))
      and not exists (select 1 from public.payment_fulfillment_attempts a
        where a.payment_order_id = o.id and a.status = 'processing' and a.lease_expires_at > clock_timestamp())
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
