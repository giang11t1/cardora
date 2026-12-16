create table public.payment_preparations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  invitation_id uuid not null,
  payment_order_id uuid unique references public.payment_orders(id) on delete restrict,
  plan_key text not null check (plan_key in ('basic', 'premium', 'luxury')),
  wedding_slug text not null check (
    char_length(wedding_slug) between 3 and 60
    and wedding_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and wedding_slug not in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www')
  ),
  content_snapshot jsonb not null check (jsonb_typeof(content_snapshot) = 'object' and pg_column_size(content_snapshot) <= 4194304),
  asset_map jsonb not null check (jsonb_typeof(asset_map) = 'object' and pg_column_size(asset_map) <= 131072),
  status text not null default 'active' check (status in ('active', 'expired', 'released')),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (invitation_id, user_id) references public.invitations(id, owner_id) on delete restrict
);

create unique index payment_preparations_active_slug_idx on public.payment_preparations (wedding_slug) where status = 'active';
create index payment_preparations_owner_created_idx on public.payment_preparations (user_id, created_at desc);
create index payment_preparations_invitation_idx on public.payment_preparations (invitation_id);
create index payment_preparations_expiry_idx on public.payment_preparations (expires_at) where status = 'active' and payment_order_id is null;

alter table public.payment_preparations enable row level security;
revoke all on public.payment_preparations from public, anon, authenticated, service_role;
grant select on public.payment_preparations to authenticated, service_role;
create policy "Owners can read payment preparations" on public.payment_preparations
  for select to authenticated using ((select auth.uid()) = user_id);

-- Both preparation and publication serialize on the same slug-specific lock.
create function public.lock_wedding_slug(candidate text)
returns void language sql volatile set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cardora:wedding-slug:' || candidate, 0))
$$;
revoke all on function public.lock_wedding_slug(text) from public, anon, authenticated;

create function public.guard_reserved_wedding_slug()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.wedding_slug is null then return new; end if;
  perform public.lock_wedding_slug(new.wedding_slug);
  if exists (
    select 1 from public.payment_preparations p
    where p.wedding_slug = new.wedding_slug and p.status = 'active'
      and (p.payment_order_id is not null or p.expires_at > pg_catalog.clock_timestamp())
      and (p.invitation_id <> new.id or p.user_id <> new.owner_id)
  ) then raise unique_violation using message = 'Wedding slug is reserved'; end if;
  return new;
end
$$;
revoke all on function public.guard_reserved_wedding_slug() from public, anon, authenticated;
create trigger invitations_guard_reserved_slug
before insert or update of wedding_slug, owner_id on public.invitations
for each row execute function public.guard_reserved_wedding_slug();

create or replace function public.check_wedding_slug_available(candidate text, target_id uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.invitations i where i.wedding_slug = candidate and i.id is distinct from target_id
  ) and not exists (
    select 1 from public.payment_preparations p
    where p.wedding_slug = candidate and p.status = 'active'
      and (p.payment_order_id is not null or p.expires_at > pg_catalog.now())
      and (p.invitation_id is distinct from target_id or p.user_id is distinct from (select auth.uid()))
  )
$$;
revoke all on function public.check_wedding_slug_available(text, uuid) from public, anon;
grant execute on function public.check_wedding_slug_available(text, uuid) to authenticated;

create function public.create_payment_preparation(
  p_user_id uuid, p_invitation_id uuid, p_plan_key text, p_slug text, p_snapshot jsonb, p_asset_map jsonb
)
returns public.payment_preparations language plpgsql security definer set search_path = '' as $$
declare result public.payment_preparations%rowtype;
begin
  if not exists (
    select 1 from public.invitations i where i.id = p_invitation_id and i.owner_id = p_user_id for update
  ) then raise no_data_found using message = 'Invitation not found for owner'; end if;
  if p_slug is null or char_length(p_slug) not between 3 and 60
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_slug in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www') then
    raise exception using errcode = '22023', message = 'Invalid wedding slug';
  end if;
  perform public.lock_wedding_slug(p_slug);
  update public.payment_preparations set status = 'expired', updated_at = pg_catalog.now()
    where wedding_slug = p_slug and status = 'active' and payment_order_id is null
      and expires_at <= pg_catalog.clock_timestamp();
  if exists (select 1 from public.invitations where wedding_slug = p_slug and id <> p_invitation_id) then
    raise unique_violation using message = 'Wedding slug is already in use';
  end if;
  insert into public.payment_preparations(user_id, invitation_id, plan_key, wedding_slug, content_snapshot, asset_map)
    values (p_user_id, p_invitation_id, p_plan_key, p_slug, p_snapshot, p_asset_map)
    returning * into result;
  return result;
end
$$;
revoke all on function public.create_payment_preparation(uuid,uuid,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.create_payment_preparation(uuid,uuid,text,text,jsonb,jsonb) to service_role;

create function public.attach_payment_preparation(p_preparation_id uuid, p_user_id uuid, p_order_id uuid)
returns public.payment_preparations language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype; payment public.payment_orders%rowtype;
begin
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id;
  if not found then raise no_data_found using message = 'Preparation not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id for update;
  if prep.status <> 'active' or prep.expires_at <= pg_catalog.clock_timestamp() or prep.payment_order_id is not null then
    raise exception using errcode = '23514', message = 'Preparation cannot be attached';
  end if;
  select * into payment from public.payment_orders where id = p_order_id for update;
  if not found or payment.user_id <> prep.user_id or payment.invitation_id <> prep.invitation_id
    or payment.plan_key <> prep.plan_key or payment.wedding_slug <> prep.wedding_slug
    or payment.status <> 'pending' then
    raise exception using errcode = '22023', message = 'Order does not match preparation';
  end if;
  update public.payment_preparations set payment_order_id = payment.id, updated_at = pg_catalog.now()
    where id = prep.id returning * into prep;
  return prep;
end
$$;
revoke all on function public.attach_payment_preparation(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.attach_payment_preparation(uuid,uuid,uuid) to service_role;

create function public.release_payment_preparation(p_preparation_id uuid, p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype; payment public.payment_orders%rowtype;
begin
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id;
  if not found then raise no_data_found using message = 'Preparation not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id for update;
  if prep.status <> 'active' then return false; end if;
  if prep.payment_order_id is not null then
    select * into payment from public.payment_orders where id = prep.payment_order_id for update;
    if payment.status <> 'paid' or payment.fulfillment_status <> 'completed' then
      raise exception using errcode = '23514', message = 'Order-linked reservation must remain held';
    end if;
  end if;
  update public.payment_preparations set status = 'released', updated_at = pg_catalog.now() where id = prep.id;
  return true;
end
$$;
revoke all on function public.release_payment_preparation(uuid,uuid) from public, anon, authenticated;
grant execute on function public.release_payment_preparation(uuid,uuid) to service_role;

-- Once linked, a service-role order update cannot invalidate reservation ownership.
create function public.guard_prepared_order_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.user_id, new.invitation_id, new.plan_key, new.wedding_slug)
       is distinct from (old.user_id, old.invitation_id, old.plan_key, old.wedding_slug)
    and exists (select 1 from public.payment_preparations where payment_order_id = old.id) then
    raise exception using errcode = '23514', message = 'Prepared order identity cannot change';
  end if;
  return new;
end
$$;
revoke all on function public.guard_prepared_order_identity() from public, anon, authenticated;
create trigger payment_orders_guard_prepared_identity
before update of user_id, invitation_id, plan_key, wedding_slug on public.payment_orders
for each row execute function public.guard_prepared_order_identity();
