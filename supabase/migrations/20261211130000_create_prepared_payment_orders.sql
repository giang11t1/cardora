alter table public.payment_orders add column provider_qr_code text
  check (provider_qr_code is null or char_length(provider_qr_code) between 1 and 8192);

-- A single transaction reserves the provider code and attaches the order.
create function public.create_prepared_payment_order(p_preparation_id uuid, p_user_id uuid, p_order_code bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  prep public.payment_preparations%rowtype;
  batch public.payment_preparation_asset_batches%rowtype;
  payment public.payment_orders%rowtype;
  price integer;
begin
  select * into batch from public.payment_preparation_asset_batches
    where preparation_id = p_preparation_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Protected preparation not found'; end if;
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id;
  if not found then raise exception using errcode = 'P0002', message = 'Preparation not found'; end if;
  perform public.lock_wedding_slug(prep.wedding_slug);
  select * into prep from public.payment_preparations where id = p_preparation_id and user_id = p_user_id for update;
  if prep.status <> 'active' or batch.status <> 'ready'
    or batch.user_id <> prep.user_id or batch.invitation_id <> prep.invitation_id
    or batch.asset_map <> prep.asset_map then
    raise exception using errcode = '23514', message = 'Preparation is not active';
  end if;
  if exists (select 1 from public.invitations where wedding_slug = prep.wedding_slug and id <> prep.invitation_id)
    or exists (select 1 from jsonb_each_text(prep.asset_map) e
      where not exists (select 1 from storage.objects o where o.bucket_id = 'payment-preparation-assets' and o.name = e.value)) then
    raise exception using errcode = '23514', message = 'Preparation assets or reservation are invalid';
  end if;
  price := case prep.plan_key when 'basic' then 99000 when 'premium' then 199000 when 'luxury' then 349000 end;
  if prep.payment_order_id is not null then
    select * into payment from public.payment_orders where id = prep.payment_order_id;
    if not found or payment.user_id <> prep.user_id or payment.invitation_id <> prep.invitation_id
      or payment.plan_key <> prep.plan_key or payment.wedding_slug <> prep.wedding_slug
      or payment.amount <> price or payment.currency <> 'VND' then
      raise exception using errcode = '23514', message = 'Order does not match preparation';
    end if;
    return jsonb_build_object('order_id', payment.id, 'created', false, 'qr_code', payment.provider_qr_code);
  end if;
  if prep.expires_at <= clock_timestamp() then
    raise exception using errcode = '23514', message = 'Preparation expired';
  end if;
  insert into public.payment_orders(user_id, invitation_id, plan_key, wedding_slug, amount, provider_order_code, expires_at)
    values (prep.user_id, prep.invitation_id, prep.plan_key, prep.wedding_slug, price, p_order_code,
      date_trunc('second', clock_timestamp()) + interval '30 minutes') returning * into payment;
  perform public.attach_payment_preparation(prep.id, p_user_id, payment.id);
  return jsonb_build_object('order_id', payment.id, 'created', true, 'qr_code', null);
end
$$;
revoke all on function public.create_prepared_payment_order(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.create_prepared_payment_order(uuid,uuid,bigint) to service_role;

create function public.store_prepared_payment_link(p_order_id uuid, p_user_id uuid, p_link_id text, p_checkout_url text, p_qr_code text, p_expires_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.payment_orders set provider_payment_link_id = p_link_id, checkout_url = p_checkout_url,
    provider_qr_code = p_qr_code, expires_at = p_expires_at
  where id = p_order_id and user_id = p_user_id and status = 'pending'
    and provider_payment_link_id is null and checkout_url is null and provider_qr_code is null
    and p_link_id is not null and length(trim(p_link_id)) > 0
    and p_checkout_url ~ '^https://' and p_qr_code is not null and length(p_qr_code) between 1 and 8192
    and p_expires_at = expires_at;
  if not found then raise exception using errcode = '23514', message = 'Payment link cannot be stored'; end if;
end
$$;
revoke all on function public.store_prepared_payment_link(uuid,uuid,text,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.store_prepared_payment_link(uuid,uuid,text,text,text,timestamptz) to service_role;
