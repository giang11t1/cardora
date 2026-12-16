create table public.payment_fulfillment_attempts (
  token uuid primary key default gen_random_uuid(),
  payment_order_id uuid not null references public.payment_orders(id) on delete restrict,
  status text not null check (status in ('processing', 'failed', 'abandoned', 'completed')),
  lease_expires_at timestamptz not null,
  failure_code text check (failure_code is null or failure_code ~ '^[a-z0-9_]{1,64}$'),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((status = 'processing') = (finished_at is null)),
  check ((status = 'failed') = (failure_code is not null))
);
create unique index payment_fulfillment_one_active_attempt
  on public.payment_fulfillment_attempts(payment_order_id) where status = 'processing';
create index payment_fulfillment_attempts_order_idx on public.payment_fulfillment_attempts(payment_order_id, created_at desc);
alter table public.payment_fulfillment_attempts enable row level security;
revoke all on public.payment_fulfillment_attempts from public, anon, authenticated, service_role;

create function public.lock_late_payment_for_fulfillment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type = 'payment.late' then
    perform 1 from public.payment_orders where id = new.payment_order_id for update;
  end if;
  return new;
end
$$;
revoke all on function public.lock_late_payment_for_fulfillment() from public, anon, authenticated, service_role;
create trigger payment_events_lock_late_fulfillment before insert on public.payment_events
for each row execute function public.lock_late_payment_for_fulfillment();

-- Call while holding the asset batch, slug, preparation and order locks.
create function public.assert_fulfillment_ready(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare payment public.payment_orders%rowtype; prep public.payment_preparations%rowtype;
  batch public.payment_preparation_asset_batches%rowtype; expected_price integer;
begin
  select * into payment from public.payment_orders where id = p_order_id;
  if not found then raise no_data_found using message = 'Payment order not found'; end if;
  select * into prep from public.payment_preparations where payment_order_id = payment.id;
  if not found then raise exception using errcode = '23514', message = 'Preparation not found'; end if;
  select * into batch from public.payment_preparation_asset_batches where preparation_id = prep.id;
  expected_price := case payment.plan_key when 'basic' then 99000 when 'premium' then 199000 when 'luxury' then 349000 end;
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
    or payment.amount is distinct from expected_price or payment.currency <> 'VND'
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
revoke all on function public.assert_fulfillment_ready(uuid) from public, anon, authenticated, service_role;

create function public.claim_payment_fulfillment(p_order_id uuid)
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
  perform public.assert_fulfillment_ready(p_order_id);
  select * into attempt from public.payment_fulfillment_attempts
    where payment_order_id = p_order_id and status = 'processing' for update;
  if found and attempt.lease_expires_at > clock_timestamp() then
    return jsonb_build_object('status', 'processing');
  end if;
  if found then
    update public.payment_fulfillment_attempts set status = 'abandoned', finished_at = clock_timestamp() where token = attempt.token;
  end if;
  insert into public.payment_fulfillment_attempts(payment_order_id, status, lease_expires_at)
    values (p_order_id, 'processing', clock_timestamp() + interval '5 minutes') returning * into attempt;
  update public.payment_orders set fulfillment_status = 'processing' where id = p_order_id;
  return jsonb_build_object('status', 'claimed', 'token', attempt.token, 'lease_expires_at', attempt.lease_expires_at, 'preparation_id', prep.id);
end
$$;
revoke all on function public.claim_payment_fulfillment(uuid) from public, anon, authenticated;
grant execute on function public.claim_payment_fulfillment(uuid) to service_role;

create function public.fail_payment_fulfillment(p_order_id uuid, p_token uuid, p_failure_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare payment public.payment_orders%rowtype; attempt public.payment_fulfillment_attempts%rowtype;
begin
  if p_failure_code is null or p_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception using errcode = '22023', message = 'Invalid failure code';
  end if;
  select * into payment from public.payment_orders where id = p_order_id for update;
  select * into attempt from public.payment_fulfillment_attempts where token = p_token and payment_order_id = p_order_id for update;
  if not found then raise no_data_found using message = 'Fulfillment claim not found'; end if;
  if attempt.status = 'failed' and attempt.failure_code = p_failure_code then return; end if;
  if payment.status <> 'paid' or payment.fulfillment_status <> 'processing'
    or attempt.status <> 'processing' or attempt.lease_expires_at <= clock_timestamp() then
    raise exception using errcode = '23514', message = 'Fulfillment claim is not active';
  end if;
  update public.payment_fulfillment_attempts set status = 'failed', failure_code = p_failure_code, finished_at = clock_timestamp() where token = p_token;
  update public.payment_orders set fulfillment_status = 'failed' where id = p_order_id;
end
$$;
revoke all on function public.fail_payment_fulfillment(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.fail_payment_fulfillment(uuid,uuid,text) to service_role;

create function public.guard_payment_fulfillment_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.fulfillment_status = 'completed' and new.fulfillment_status <> 'completed' then
    raise exception using errcode = '23514', message = 'Completed fulfillment cannot be reversed';
  end if;
  if new.fulfillment_status = 'completed'
    and (tg_op = 'INSERT' or old.fulfillment_status <> 'completed')
    and not exists (
      select 1 from public.payment_fulfillment_attempts a
      join public.invitations i on i.id = new.invitation_id and i.owner_id = new.user_id
      where a.payment_order_id = new.id and a.status = 'completed'
        and i.status = 'published' and i.wedding_slug = new.wedding_slug
        and i.published_at is not null and i.published_snapshot is not null
    ) then
    raise exception using errcode = '23514', message = 'Fulfillment requires a committed publication';
  end if;
  return new;
end
$$;
revoke all on function public.guard_payment_fulfillment_completion() from public, anon, authenticated, service_role;
create trigger payment_orders_guard_fulfillment_completion
before insert or update of fulfillment_status on public.payment_orders
for each row execute function public.guard_payment_fulfillment_completion();

-- Publication and completion are committed together; a stale worker cannot publish.
create function public.complete_payment_fulfillment(p_order_id uuid, p_token uuid, p_snapshot jsonb, p_asset_paths text[])
returns void language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype; payment public.payment_orders%rowtype;
  attempt public.payment_fulfillment_attempts%rowtype; batch public.payment_preparation_asset_batches%rowtype;
  expected_paths text[]; submitted_paths text[];
begin
  select * into prep from public.payment_preparations where payment_order_id = p_order_id;
  if not found then raise no_data_found using message = 'Preparation not found'; end if;
  select * into batch from public.payment_preparation_asset_batches where preparation_id = prep.id for update;
  if not found then raise no_data_found using message = 'Protected assets not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = prep.id for update;
  select * into payment from public.payment_orders where id = p_order_id for update;
  select * into attempt from public.payment_fulfillment_attempts where token = p_token and payment_order_id = p_order_id for update;
  if not found then raise no_data_found using message = 'Fulfillment claim not found'; end if;
  if payment.fulfillment_status = 'completed' and attempt.status = 'completed' then return; end if;
  if payment.fulfillment_status <> 'processing' or attempt.status <> 'processing'
    or attempt.lease_expires_at <= clock_timestamp() then
    raise exception using errcode = '23514', message = 'Fulfillment claim is not active';
  end if;
  perform public.assert_fulfillment_ready(p_order_id);
  if p_asset_paths is null then raise exception using errcode = '22023', message = 'Asset paths are required'; end if;
  select coalesce(array_agg(distinct substr(e.value, length(batch.id::text) + 2) order by substr(e.value, length(batch.id::text) + 2)), array[]::text[])
    into expected_paths from jsonb_each_text(prep.asset_map) e;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into submitted_paths from unnest(p_asset_paths) p;
  if expected_paths is distinct from submitted_paths then
    raise exception using errcode = '23514', message = 'Publication assets do not match preparation';
  end if;
  if not exists (select 1 from public.invitation_publication_entitlements e
    where e.owner_id = payment.user_id and e.invitation_id = payment.invitation_id
      and e.source = 'payment' and e.package_id = payment.plan_key
      and e.status = 'active' and e.expires_at > clock_timestamp()) then
    raise exception using errcode = '23514', message = 'Payment entitlement not active';
  end if;
  perform public.publish_wedding_invitation(payment.invitation_id, payment.user_id, payment.wedding_slug, p_snapshot, p_asset_paths);
  update public.payment_fulfillment_attempts set status = 'completed', finished_at = clock_timestamp() where token = p_token;
  update public.payment_orders set fulfillment_status = 'completed', fulfilled_at = clock_timestamp() where id = p_order_id;
end
$$;
revoke all on function public.complete_payment_fulfillment(uuid,uuid,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.complete_payment_fulfillment(uuid,uuid,jsonb,text[]) to service_role;
