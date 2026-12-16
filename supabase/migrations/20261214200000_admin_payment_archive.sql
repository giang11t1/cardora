alter table public.payment_orders add column deleted_at timestamptz;

-- Keep administrator identities out of owner-readable payment records.
create table public.payment_archive_audit (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.payment_orders(id),
  actor_id uuid,
  action text not null check (action in ('archived', 'reopened')),
  created_at timestamptz not null default clock_timestamp()
);
alter table public.payment_archive_audit enable row level security;
revoke all on public.payment_archive_audit from public, anon, authenticated, service_role;

-- The trusted caller has independently checked the provider immediately before
-- calling this function; the evidence is matched again under row locks.
create function public.archive_verified_payment_orders(p_actor uuid, p_evidence jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare entry jsonb; payment public.payment_orders%rowtype; total integer := 0;
begin
  if not exists (select 1 from public.cardora_admins where user_id = p_actor)
    or jsonb_typeof(p_evidence) is distinct from 'array'
    or jsonb_array_length(p_evidence) not between 1 and 10
    or (select count(distinct value->>'id') from jsonb_array_elements(p_evidence)) <> jsonb_array_length(p_evidence) then
    raise exception using errcode = '22023', message = 'Invalid archive request';
  end if;
  for entry in select value from jsonb_array_elements(p_evidence) order by value->>'id' loop
    select * into payment from public.payment_orders where id = (entry->>'id')::uuid for update;
    if not found or payment.deleted_at is not null or payment.provider <> 'payos'
      or payment.status not in ('cancelled', 'expired', 'failed')
      or payment.status is distinct from entry->>'local_status'
      or payment.fulfillment_status <> 'pending' or payment.paid_at is not null or payment.fulfilled_at is not null
      or payment.provider_order_code::text is distinct from entry->>'code'
      or payment.provider_payment_link_id is null or payment.provider_payment_link_id is distinct from entry->>'link_id'
      or payment.amount::text is distinct from entry->>'amount'
      or coalesce(entry->>'provider_status', '') not in ('CANCELLED', 'EXPIRED')
      or entry->>'amount_paid' is distinct from '0'
      or entry->>'transaction_count' is distinct from '0'
      or exists (select 1 from public.payment_events e where e.payment_order_id = payment.id
        and e.event_type not in ('payment.cancelled', 'payment.expired')) then
      raise exception using errcode = '23514', message = 'Payment order cannot be archived';
    end if;
    update public.payment_orders set deleted_at = clock_timestamp() where id = payment.id;
    insert into public.payment_archive_audit(order_id, actor_id, action) values (payment.id, p_actor, 'archived');
    total := total + 1;
  end loop;
  return total;
end
$$;
revoke all on function public.archive_verified_payment_orders(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.archive_verified_payment_orders(uuid,jsonb) to service_role;

-- A late or uncertain payment must return to the operational ledger.
create function public.reopen_archived_payment_on_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type not in ('payment.cancelled', 'payment.expired') then
    update public.payment_orders set deleted_at = null where id = new.payment_order_id and deleted_at is not null;
    if found then
      insert into public.payment_archive_audit(order_id, actor_id, action) values (new.payment_order_id, null, 'reopened');
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.reopen_archived_payment_on_event() from public, anon, authenticated, service_role;
create trigger reopen_archived_payment_after_event after insert on public.payment_events
  for each row execute function public.reopen_archived_payment_on_event();

create function public.reopen_archived_payment_on_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is not null and new.deleted_at is not null
    and (new.status not in ('cancelled', 'expired', 'failed') or new.fulfillment_status <> 'pending'
      or new.paid_at is not null or new.fulfilled_at is not null) then
    new.deleted_at := null;
    insert into public.payment_archive_audit(order_id, actor_id, action) values (old.id, null, 'reopened');
  end if;
  return new;
end
$$;
revoke all on function public.reopen_archived_payment_on_update() from public, anon, authenticated, service_role;
create trigger reopen_archived_payment_before_update before update on public.payment_orders
  for each row execute function public.reopen_archived_payment_on_update();
