create table public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  invitation_id uuid not null,
  plan_key text not null check (plan_key in ('basic', 'premium', 'luxury')),
  wedding_slug text not null check (
    char_length(wedding_slug) between 3 and 60
    and wedding_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and wedding_slug not in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www')
  ),
  amount integer not null check (amount > 0),
  currency text not null default 'VND' check (currency = 'VND'),
  provider text not null default 'payos' check (provider = 'payos'),
  provider_order_code bigint not null check (provider_order_code between 1 and 9007199254740991),
  provider_payment_link_id text check (provider_payment_link_id is null or char_length(btrim(provider_payment_link_id)) between 1 and 255),
  checkout_url text check (checkout_url is null or (char_length(checkout_url) <= 2048 and checkout_url ~ '^https://')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled', 'expired', 'failed')),
  fulfillment_status text not null default 'pending' check (fulfillment_status in ('pending', 'processing', 'completed', 'failed')),
  expires_at timestamptz not null,
  paid_at timestamptz,
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (invitation_id, user_id) references public.invitations(id, owner_id) on delete restrict,
  unique (provider, provider_order_code),
  unique (provider, provider_payment_link_id),
  check ((status = 'paid') = (paid_at is not null)),
  check ((fulfillment_status = 'completed') = (fulfilled_at is not null)),
  check (fulfillment_status = 'pending' or status = 'paid')
);

create index payment_orders_user_created_idx on public.payment_orders (user_id, created_at desc);
create index payment_orders_invitation_idx on public.payment_orders (invitation_id);
create index payment_orders_status_expires_idx on public.payment_orders (status, expires_at);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  payment_order_id uuid not null references public.payment_orders(id) on delete restrict,
  provider_event_key text not null unique check (char_length(btrim(provider_event_key)) between 1 and 255),
  event_type text not null check (char_length(btrim(event_type)) between 1 and 100),
  processed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index payment_events_order_created_idx on public.payment_events (payment_order_id, created_at desc);

create function public.payment_order_set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$$;
create trigger payment_orders_set_updated_at before update on public.payment_orders
for each row execute function public.payment_order_set_updated_at();

alter table public.payment_orders enable row level security;
alter table public.payment_events enable row level security;
revoke all on public.payment_orders, public.payment_events from public, anon, authenticated;
grant select on public.payment_orders to authenticated;
grant all on public.payment_orders, public.payment_events to service_role;
create policy "Owners can read payment orders" on public.payment_orders
  for select to authenticated using ((select auth.uid()) = user_id);

-- A duplicate event is accepted only when its order and type match.
create function public.record_payment_event(p_order_id uuid, p_event_key text, p_event_type text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare existing public.payment_events%rowtype;
begin
  insert into public.payment_events(payment_order_id, provider_event_key, event_type)
    values (p_order_id, p_event_key, p_event_type)
    on conflict (provider_event_key) do nothing;
  if found then return true; end if;
  select * into existing from public.payment_events where provider_event_key = p_event_key;
  if existing.payment_order_id is distinct from p_order_id or existing.event_type is distinct from p_event_type then
    raise exception using errcode = '23505', message = 'Payment event key already belongs to another event';
  end if;
  return false;
end
$$;
revoke all on function public.record_payment_event(uuid,text,text) from public, anon, authenticated;
grant execute on function public.record_payment_event(uuid,text,text) to service_role;

-- The caller must verify the provider response or signature before invoking this RPC.
create function public.record_verified_payment(
  p_order_code bigint, p_link_id text, p_amount integer, p_paid_at timestamptz, p_event_key text
)
returns public.payment_orders language plpgsql security definer set search_path = ''
as $$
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
  perform public.record_payment_event(payment.id, p_event_key, 'payment.verified');
  if payment.status <> 'paid' then
    update public.payment_orders set status = 'paid', paid_at = p_paid_at
      where id = payment.id returning * into payment;
  end if;
  return payment;
end
$$;
revoke all on function public.record_verified_payment(bigint,text,integer,timestamptz,text) from public, anon, authenticated;
grant execute on function public.record_verified_payment(bigint,text,integer,timestamptz,text) to service_role;
