-- Reserved destination names are isolated per lease and protected from browser writes.
create table public.payment_fulfillment_assets (
  token uuid not null references public.payment_fulfillment_attempts(token) on delete restrict,
  source_path text not null,
  destination_path text not null unique,
  primary key (token, source_path)
);
alter table public.payment_fulfillment_assets enable row level security;
revoke all on public.payment_fulfillment_assets from public, anon, authenticated, service_role;

create function public.is_fulfillment_asset(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payment_fulfillment_assets where destination_path = p_name)
$$;
revoke all on function public.is_fulfillment_asset(text) from public, anon;
grant execute on function public.is_fulfillment_asset(text) to authenticated;

create policy "Protect fulfillment assets from client inserts" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'invitation-assets' or not public.is_fulfillment_asset(name));
create policy "Protect fulfillment assets from client updates" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'invitation-assets' or not public.is_fulfillment_asset(name))
  with check (bucket_id <> 'invitation-assets' or not public.is_fulfillment_asset(name));
create policy "Protect fulfillment assets from client deletes" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'invitation-assets' or not public.is_fulfillment_asset(name));

create function public.prepare_payment_fulfillment(p_order_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare payment public.payment_orders%rowtype; prep public.payment_preparations%rowtype;
  batch public.payment_preparation_asset_batches%rowtype; attempt public.payment_fulfillment_attempts%rowtype;
  asset record; destination text; digest text; mapping jsonb;
begin
  select * into prep from public.payment_preparations where payment_order_id = p_order_id;
  if not found then raise no_data_found using message = 'Preparation not found'; end if;
  select * into batch from public.payment_preparation_asset_batches where preparation_id = prep.id for update;
  if not found then raise no_data_found using message = 'Protected assets not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = prep.id for update;
  select * into payment from public.payment_orders where id = p_order_id for update;
  select * into attempt from public.payment_fulfillment_attempts where token = p_token and payment_order_id = p_order_id for update;
  if not found or payment.fulfillment_status <> 'processing' or attempt.status <> 'processing'
    or attempt.lease_expires_at <= clock_timestamp() then
    raise exception using errcode = '23514', message = 'Fulfillment claim is not active';
  end if;
  perform public.assert_fulfillment_ready(p_order_id);
  for asset in select distinct value from jsonb_each_text(prep.asset_map) loop
    if asset.value !~ ('^' || batch.id::text || '/' || payment.user_id::text || '/' || payment.invitation_id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$') then
      raise exception using errcode = '23514', message = 'Invalid protected asset path';
    end if;
    digest := pg_catalog.md5(p_token::text || ':' || asset.value);
    destination := payment.user_id::text || '/' || payment.invitation_id::text || '/'
      || substr(digest, 1, 8) || '-' || substr(digest, 9, 4) || '-' || substr(digest, 13, 4) || '-'
      || substr(digest, 17, 4) || '-' || substr(digest, 21, 12) || '.' || split_part(asset.value, '.', 2);
    insert into public.payment_fulfillment_assets(token, source_path, destination_path)
      values (p_token, asset.value, destination) on conflict (token, source_path) do nothing;
  end loop;
  select coalesce(jsonb_object_agg(e.key, a.destination_path), '{}'::jsonb) into mapping
    from jsonb_each_text(prep.asset_map) e
    join public.payment_fulfillment_assets a on a.token = p_token and a.source_path = e.value;
  return jsonb_build_object('order', to_jsonb(payment), 'preparation', to_jsonb(prep), 'asset_map', mapping);
end
$$;
revoke all on function public.prepare_payment_fulfillment(uuid,uuid) from public, anon, authenticated;
grant execute on function public.prepare_payment_fulfillment(uuid,uuid) to service_role;

-- A single transaction activates the purchased entitlement and publishes.
create or replace function public.complete_payment_fulfillment(p_order_id uuid, p_token uuid, p_snapshot jsonb, p_asset_paths text[])
returns void language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype; payment public.payment_orders%rowtype;
  attempt public.payment_fulfillment_attempts%rowtype; expected_paths text[]; submitted_paths text[];
  duration interval;
begin
  select * into prep from public.payment_preparations where payment_order_id = p_order_id;
  if not found then raise no_data_found using message = 'Preparation not found'; end if;
  perform 1 from public.payment_preparation_asset_batches where preparation_id = prep.id for update;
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
  select coalesce(array_agg(distinct a.destination_path order by a.destination_path), array[]::text[])
    into expected_paths from jsonb_each_text(prep.asset_map) e
      join public.payment_fulfillment_assets a on a.token = p_token and a.source_path = e.value;
  if (select count(distinct value) from jsonb_each_text(prep.asset_map)) <> cardinality(expected_paths) then
    raise exception using errcode = '23514', message = 'Fulfillment assets are not reserved';
  end if;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into submitted_paths from unnest(p_asset_paths) p;
  if expected_paths is distinct from submitted_paths then
    raise exception using errcode = '23514', message = 'Publication assets do not match claim';
  end if;
  duration := case payment.plan_key when 'basic' then interval '90 days' when 'premium' then interval '365 days'
    when 'luxury' then interval '3 years' end;
  insert into public.invitation_publication_entitlements(owner_id, invitation_id, source, package_id, status, expires_at)
    values (payment.user_id, payment.invitation_id, 'payment', payment.plan_key, 'active', clock_timestamp() + duration)
  on conflict (owner_id, invitation_id, source) do update set
    package_id = excluded.package_id, status = 'active',
    expires_at = greatest(public.invitation_publication_entitlements.expires_at, excluded.expires_at);
  perform public.publish_wedding_invitation(payment.invitation_id, payment.user_id, payment.wedding_slug, p_snapshot, p_asset_paths);
  update public.payment_fulfillment_attempts set status = 'completed', finished_at = clock_timestamp() where token = p_token;
  update public.payment_orders set fulfillment_status = 'completed', fulfilled_at = clock_timestamp() where id = p_order_id;
end
$$;
revoke all on function public.complete_payment_fulfillment(uuid,uuid,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.complete_payment_fulfillment(uuid,uuid,jsonb,text[]) to service_role;
