alter table public.payment_orders add column provider_transfer_details jsonb
  check (provider_transfer_details is null or (
    jsonb_typeof(provider_transfer_details) = 'object'
    and provider_transfer_details ?& array['orderCode', 'paymentLinkId', 'amount', 'bin', 'accountName', 'accountNumber', 'description']
    and jsonb_typeof(provider_transfer_details->'orderCode') = 'number'
    and jsonb_typeof(provider_transfer_details->'amount') = 'number'
    and jsonb_typeof(provider_transfer_details->'paymentLinkId') = 'string'
    and jsonb_typeof(provider_transfer_details->'bin') = 'string'
    and jsonb_typeof(provider_transfer_details->'accountName') = 'string'
    and jsonb_typeof(provider_transfer_details->'accountNumber') = 'string'
    and jsonb_typeof(provider_transfer_details->'description') = 'string'
    and provider_transfer_details->>'orderCode' = provider_order_code::text
    and provider_transfer_details->>'paymentLinkId' = provider_payment_link_id
    and provider_transfer_details->>'amount' = amount::text
    and provider_transfer_details->>'bin' ~ '^[0-9]{6}$'
    and provider_transfer_details->>'accountNumber' ~ '^[A-Za-z0-9]{1,32}$'
    and length(provider_transfer_details->>'accountName') between 1 and 256
    and length(provider_transfer_details->>'description') between 1 and 512
  ) is true);

create function public.store_prepared_payment_link_details(
  p_order_id uuid, p_user_id uuid, p_link_id text, p_checkout_url text,
  p_qr_code text, p_expires_at timestamptz, p_transfer_details jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.store_prepared_payment_link(
    p_order_id, p_user_id, p_link_id, p_checkout_url, p_qr_code, p_expires_at
  );
  update public.payment_orders set provider_transfer_details = p_transfer_details
  where id = p_order_id and user_id = p_user_id;
end
$$;
revoke all on function public.store_prepared_payment_link_details(uuid,uuid,text,text,text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.store_prepared_payment_link_details(uuid,uuid,text,text,text,timestamptz,jsonb) to service_role;
