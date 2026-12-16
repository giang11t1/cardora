-- Serialize a verified transaction event with cancellation. If cancellation
-- won the race, retrying the webhook records it as a late payment instead.
create function public.guard_webhook_payment_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare order_status text;
begin
  if new.event_type not in ('payment.webhook', 'payment.reconciliation') then return new; end if;
  select status into order_status from public.payment_orders
    where id = new.payment_order_id for update;
  if not found or (new.event_type = 'payment.webhook' and order_status not in ('pending', 'paid')) then
    raise exception using errcode = '23514', message = 'Payment requires reconciliation';
  end if;
  return new;
end
$$;
revoke all on function public.guard_webhook_payment_event() from public, anon, authenticated;
create trigger payment_events_guard_webhook
before insert on public.payment_events
for each row execute function public.guard_webhook_payment_event();

create function public.guard_webhook_order_cancellation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'pending' and new.status in ('cancelled', 'expired')
    and exists (select 1 from public.payment_events
      where payment_order_id = new.id and event_type in ('payment.webhook', 'payment.reconciliation')) then
    raise exception using errcode = '23514', message = 'Payment requires reconciliation';
  end if;
  return new;
end
$$;
revoke all on function public.guard_webhook_order_cancellation() from public, anon, authenticated;
create trigger payment_orders_guard_webhook_cancellation
before update of status on public.payment_orders
for each row execute function public.guard_webhook_order_cancellation();
