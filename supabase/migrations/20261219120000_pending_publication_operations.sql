-- Pending operations are separate from legacy payment preparations. All three
-- slug writers serialize on the same advisory lock used by legacy checkout.
-- The durable mutex row also forces a serialization failure for stale
-- REPEATABLE READ/SERIALIZABLE snapshots after another writer commits.
create table public.wedding_slug_lock_keys (slug text primary key);
revoke all on public.wedding_slug_lock_keys from public, anon, authenticated, service_role;

create or replace function public.lock_wedding_slug(candidate text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cardora:wedding-slug:' || candidate, 0));
  insert into public.wedding_slug_lock_keys as k (slug) values (candidate)
    on conflict (slug) do update set slug = excluded.slug;
end
$$;
revoke all on function public.lock_wedding_slug(text) from public, anon, authenticated, service_role;

create table public.pending_publication_operations (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null,
  owner_id uuid not null,
  slug text not null check (
    char_length(slug) between 3 and 60 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and slug not in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www')
  ),
  plan_key text not null check (plan_key in ('basic','premium','luxury')),
  content_snapshot jsonb not null check (jsonb_typeof(content_snapshot) = 'object' and pg_column_size(content_snapshot) <= 4194304),
  theme_snapshot jsonb not null check (jsonb_typeof(theme_snapshot) = 'object' and pg_column_size(theme_snapshot) <= 4194304),
  asset_map jsonb not null check (jsonb_typeof(asset_map) = 'object' and pg_column_size(asset_map) <= 131072),
  status text not null default 'reserved' check (status in ('reserved','expired','released')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp() + interval '30 minutes'),
  payment_order_id uuid unique references public.payment_orders(id) on delete restrict,
  foreign key (invitation_id, owner_id) references public.invitations(id, owner_id) on delete restrict
);
create unique index pending_publication_reserved_slug_idx
  on public.pending_publication_operations(slug) where status = 'reserved';
create index pending_publication_owner_created_idx on public.pending_publication_operations(owner_id, created_at desc);
create index pending_publication_invitation_idx on public.pending_publication_operations(invitation_id);
create index pending_publication_expiry_idx on public.pending_publication_operations(expires_at)
  where status = 'reserved' and payment_order_id is null;
alter table public.pending_publication_operations enable row level security;
revoke all on public.pending_publication_operations from public, anon, authenticated, service_role;
grant select on public.pending_publication_operations to authenticated, service_role;
create policy "Owners can read pending publication operations" on public.pending_publication_operations
  for select to authenticated using (owner_id = (select auth.uid()));

create function public.guard_pending_publication_operation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if row(new.id, new.invitation_id, new.owner_id, new.slug, new.plan_key,
    new.content_snapshot, new.theme_snapshot, new.asset_map, new.created_at, new.expires_at)
    is distinct from row(old.id, old.invitation_id, old.owner_id, old.slug, old.plan_key,
    old.content_snapshot, old.theme_snapshot, old.asset_map, old.created_at, old.expires_at)
    or (old.payment_order_id is not null and new.payment_order_id is distinct from old.payment_order_id)
    or (old.status <> 'reserved' and new.status is distinct from old.status) then
    raise exception using errcode = '23514', message = 'Pending publication snapshot and identity are immutable';
  end if;
  return new;
end
$$;
revoke all on function public.guard_pending_publication_operation() from public, anon, authenticated, service_role;
create trigger pending_publication_immutable before update on public.pending_publication_operations
  for each row execute function public.guard_pending_publication_operation();

create function public.prepare_pending_publication(
  p_invitation_id uuid, p_owner_id uuid, p_slug text, p_plan_key text,
  p_content_snapshot jsonb, p_theme_snapshot jsonb, p_asset_map jsonb, p_expected_updated_at timestamptz
)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  -- Match legacy checkout's invitation-then-slug lock order.
  select updated_at into current_revision from public.invitations where id = p_invitation_id and owner_id = p_owner_id for update;
  if not found then raise no_data_found using message = 'Invitation not found for owner'; end if;
  if p_expected_updated_at is null or current_revision is distinct from p_expected_updated_at then
    raise exception using errcode = '40001', message = 'Invitation revision changed';
  end if;
  perform public.lock_wedding_slug(p_slug);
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
revoke all on function public.prepare_pending_publication(uuid,uuid,text,text,jsonb,jsonb,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.prepare_pending_publication(uuid,uuid,text,text,jsonb,jsonb,jsonb,timestamptz) to service_role;

-- Only unattached operations can be released. Once an order is attached the
-- reservation stays held until a future reconciliation workflow releases it.
create function public.release_pending_publication(p_operation_id uuid, p_owner_id uuid, p_expired_only boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare operation public.pending_publication_operations%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Reservation release requires the trusted server boundary';
  end if;
  if p_expired_only is null then raise exception using errcode = '22023', message = 'Invalid release mode'; end if;
  select * into operation from public.pending_publication_operations where id = p_operation_id and owner_id = p_owner_id;
  if not found then raise no_data_found using message = 'Operation not found for owner'; end if;
  perform public.lock_wedding_slug(operation.slug);
  select * into operation from public.pending_publication_operations where id = p_operation_id and owner_id = p_owner_id for update;
  if operation.status <> 'reserved' then return false; end if;
  if operation.payment_order_id is not null then
    raise exception using errcode = '23514', message = 'Order-linked reservation must remain held';
  end if;
  if exists (select 1 from public.invitations where wedding_slug = operation.slug)
    or exists (select 1 from public.invitation_publications where slug = operation.slug) then
    raise exception using errcode = '23514', message = 'Published slug cannot be released';
  end if;
  if p_expired_only and operation.expires_at > clock_timestamp() then return false; end if;
  update public.pending_publication_operations set status = case when operation.expires_at <= clock_timestamp()
    then 'expired' else 'released' end where id = operation.id;
  return true;
end
$$;
revoke all on function public.release_pending_publication(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.release_pending_publication(uuid,uuid,boolean) to service_role;

-- Any future order attachment must validate its identity under the same lock;
-- legacy preparations and already fulfilled orders cannot be reused.
create function public.attach_pending_publication_order(p_operation_id uuid, p_owner_id uuid, p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare operation public.pending_publication_operations%rowtype; payment public.payment_orders%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Order attachment requires the trusted server boundary';
  end if;
  select * into operation from public.pending_publication_operations where id = p_operation_id and owner_id = p_owner_id;
  if not found then raise no_data_found using message = 'Operation not found for owner'; end if;
  perform public.lock_wedding_slug(operation.slug);
  select * into operation from public.pending_publication_operations where id = p_operation_id and owner_id = p_owner_id for update;
  select * into payment from public.payment_orders where id = p_order_id for update;
  if not found or operation.status <> 'reserved' or operation.expires_at <= clock_timestamp()
    or operation.payment_order_id is not null or payment.user_id is distinct from operation.owner_id
    or payment.invitation_id is distinct from operation.invitation_id or payment.wedding_slug is distinct from operation.slug
    or payment.plan_key is distinct from operation.plan_key or payment.status is distinct from 'pending'
    or payment.publication_id is not null
    or exists (select 1 from public.payment_preparations where payment_order_id = payment.id) then
    raise exception using errcode = '23514', message = 'Order cannot be attached to this operation';
  end if;
  update public.pending_publication_operations set payment_order_id = payment.id where id = operation.id;
end
$$;
revoke all on function public.attach_pending_publication_order(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.attach_pending_publication_order(uuid,uuid,uuid) to service_role;

create function public.guard_pending_order_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if row(new.user_id,new.invitation_id,new.plan_key,new.wedding_slug)
    is distinct from row(old.user_id,old.invitation_id,old.plan_key,old.wedding_slug)
    and exists (select 1 from public.pending_publication_operations where payment_order_id = old.id) then
    raise exception using errcode = '23514', message = 'Pending publication order identity cannot change';
  end if;
  return new;
end
$$;
revoke all on function public.guard_pending_order_identity() from public, anon, authenticated, service_role;
create trigger payment_orders_guard_pending_publication before update of user_id, invitation_id, plan_key, wedding_slug
  on public.payment_orders for each row execute function public.guard_pending_order_identity();

create function public.guard_pending_order_on_legacy_preparation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_order_id is not null then
    perform 1 from public.payment_orders where id = new.payment_order_id for update;
    if exists (select 1 from public.pending_publication_operations where payment_order_id = new.payment_order_id) then
      raise exception using errcode = '23514', message = 'Order is attached to a pending publication';
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.guard_pending_order_on_legacy_preparation() from public, anon, authenticated;
create trigger payment_preparations_guard_pending_order before insert or update of payment_order_id on public.payment_preparations
  for each row execute function public.guard_pending_order_on_legacy_preparation();

create function public.guard_pending_slug_on_legacy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.wedding_slug is null then return new; end if;
  perform public.lock_wedding_slug(new.wedding_slug);
  if exists (select 1 from public.pending_publication_operations where slug = new.wedding_slug and status = 'reserved')
    or exists (select 1 from public.invitation_publications p where p.slug = new.wedding_slug
      and not (p.legacy and p.invitation_id = new.id and p.owner_id = new.owner_id)) then
    raise unique_violation using message = 'Wedding slug is reserved or in use';
  end if;
  return new;
end
$$;
revoke all on function public.guard_pending_slug_on_legacy() from public, anon, authenticated;
create trigger invitations_guard_pending_slug before insert or update of wedding_slug, owner_id on public.invitations
  for each row execute function public.guard_pending_slug_on_legacy();

create function public.guard_pending_slug_on_preparation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'active' then return new; end if;
  perform public.lock_wedding_slug(new.wedding_slug);
  if exists (select 1 from public.pending_publication_operations where slug = new.wedding_slug and status = 'reserved')
    or exists (select 1 from public.invitation_publications p where p.slug = new.wedding_slug
      and not (p.legacy and p.invitation_id = new.invitation_id and p.owner_id = new.user_id)) then
    raise unique_violation using message = 'Wedding slug is reserved or in use';
  end if;
  return new;
end
$$;
revoke all on function public.guard_pending_slug_on_preparation() from public, anon, authenticated;
create trigger payment_preparations_guard_pending_slug before insert or update of wedding_slug, status on public.payment_preparations
  for each row execute function public.guard_pending_slug_on_preparation();

create function public.guard_pending_slug_on_publication()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_wedding_slug(new.slug);
  if exists (select 1 from public.pending_publication_operations where slug = new.slug and status = 'reserved')
    or exists (select 1 from public.invitations i where i.wedding_slug = new.slug
      and not (new.legacy and i.id = new.invitation_id and i.owner_id = new.owner_id))
    or exists (select 1 from public.payment_preparations p where p.wedding_slug = new.slug and p.status = 'active'
      and (p.payment_order_id is not null or p.expires_at > clock_timestamp())
      and not (new.legacy and p.invitation_id = new.invitation_id and p.user_id = new.owner_id)) then
    raise unique_violation using message = 'Wedding slug is reserved or in use';
  end if;
  return new;
end
$$;
revoke all on function public.guard_pending_slug_on_publication() from public, anon, authenticated;
create trigger publications_guard_pending_slug before insert or update of slug, legacy, invitation_id, owner_id
  on public.invitation_publications for each row execute function public.guard_pending_slug_on_publication();

create or replace function public.check_wedding_slug_available(candidate text, target_id uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.invitations i where i.wedding_slug = candidate and i.id is distinct from target_id
  ) and not exists (
    select 1 from public.invitation_publications p where p.slug = candidate
      and (p.legacy and p.invitation_id = target_id and p.owner_id = (select auth.uid())) is not true
  ) and not exists (
    select 1 from public.payment_preparations p where p.wedding_slug = candidate and p.status = 'active'
      and (p.payment_order_id is not null or p.expires_at > now())
      and (p.invitation_id is distinct from target_id or p.user_id is distinct from (select auth.uid()))
  ) and not exists (
    select 1 from public.pending_publication_operations p where p.slug = candidate and p.status = 'reserved'
  )
$$;
