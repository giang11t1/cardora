insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('partner-payout-receipts', 'partner-payout-receipts', false, 5242880,
  array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

create policy "Deny client access to payout receipts" on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'partner-payout-receipts')
  with check (bucket_id <> 'partner-payout-receipts');

alter table public.partner_withdrawals add column receipt_object text;

-- Historical paid rows retain their original reference. New transitions require a receipt.
do $$
declare c record;
begin
  for c in select conname from pg_catalog.pg_constraint
    where conrelid='public.partner_withdrawals'::regclass and contype='c'
      and pg_get_constraintdef(oid) like '%transfer_reference%'
  loop execute format('alter table public.partner_withdrawals drop constraint %I', c.conname); end loop;
end $$;
alter table public.partner_withdrawals add constraint partner_withdrawal_payment_evidence
  check ((status='paid' and (receipt_object is not null or
    (transfer_reference is not null and transfer_reference ~ '^[A-Z0-9][A-Z0-9 ./_-]{4,127}$')))
    or (status<>'paid' and receipt_object is null and transfer_reference is null));

create function public.guard_payout_receipt_transition()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.receipt_object is distinct from old.receipt_object and
    not (old.status='processing' and new.status='paid' and old.receipt_object is null
      and new.receipt_object is not null and new.transfer_reference is null) then
    raise exception 'Receipt is immutable' using errcode='23514';
  end if;
  if old.status='processing' and new.status='paid' and new.receipt_object is null then
    raise exception 'A payout receipt is required' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.guard_payout_receipt_transition() from public, anon, authenticated, service_role;
create trigger guard_payout_receipt_transition before update on public.partner_withdrawals
  for each row execute function public.guard_payout_receipt_transition();

create function public.guard_confirmed_payout_receipt()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.bucket_id='partner-payout-receipts' and exists (
    select 1 from public.partner_withdrawals w where w.status='paid' and w.receipt_object=old.name
  ) then raise exception 'Confirmed payout receipt is immutable' using errcode='42501'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_confirmed_payout_receipt() from public, anon, authenticated, service_role;
create trigger guard_confirmed_payout_receipt before update or delete on storage.objects
  for each row execute function public.guard_confirmed_payout_receipt();

create function public.confirm_partner_payout_receipt(p_request uuid, p_receipt text, p_actor uuid,
  p_notes text default null, p_acknowledge boolean default false, p_confirm boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare w public.partner_withdrawals; partner_status text; balance jsonb; risk boolean;
begin
  if p_actor is null or not exists(select 1 from public.cardora_admins where user_id=p_actor) then
    raise exception 'Administrator required' using errcode='42501'; end if;
  if not coalesce(p_confirm,false) or p_receipt is null
    or p_receipt !~ ('^' || p_request::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
    or (p_notes is not null and char_length(btrim(p_notes))>1000) then
    raise exception 'Invalid payout evidence' using errcode='22023'; end if;
  select * into w from public.partner_withdrawals where id=p_request;
  if not found then raise exception 'Withdrawal not found' using errcode='P0002'; end if;
  perform public.lock_partner_finances(w.partner_id);
  select status into partner_status from public.partners where id=w.partner_id for share;
  select * into w from public.partner_withdrawals where id=p_request for update;
  if w.status='paid' and w.receipt_object=p_receipt then return p_request; end if;
  if w.status<>'processing' then raise exception 'Only processing withdrawals can be paid' using errcode='23514'; end if;
  balance:=public.partner_withdrawal_balance(w.partner_id);
  risk:=w.reconciliation_required or partner_status<>'active' or (balance->>'available')::bigint<0;
  if risk and (not coalesce(p_acknowledge,false) or p_notes is null or char_length(btrim(p_notes))<1) then
    raise exception 'Reconciliation acknowledgement and reason required' using errcode='22023'; end if;
  perform 1 from storage.objects where bucket_id='partner-payout-receipts' and name=p_receipt for update;
  if not found then raise exception 'Receipt upload missing' using errcode='22023'; end if;
  update public.partner_withdrawals set status='paid', completed_at=clock_timestamp(), receipt_object=p_receipt,
    transfer_reference=null, reconciliation_required=risk, reason=nullif(btrim(p_notes),'') where id=p_request;
  insert into public.partner_withdrawal_events(withdrawal_id,from_status,to_status,actor,reason,acknowledged)
    values(p_request,'processing','paid',p_actor,nullif(btrim(p_notes),''),coalesce(p_acknowledge,false));
  return p_request;
end $$;
revoke all on function public.confirm_partner_payout_receipt(uuid,text,uuid,text,boolean,boolean) from public, anon, authenticated, service_role;
grant execute on function public.confirm_partner_payout_receipt(uuid,text,uuid,text,boolean,boolean) to service_role;

create function public.admin_payout_receipt(p_request uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare receipt text;
begin
  if not public.is_cardora_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  select receipt_object into receipt from public.partner_withdrawals where id=p_request and status='paid';
  return receipt;
end $$;
revoke all on function public.admin_payout_receipt(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_payout_receipt(uuid) to authenticated;

create or replace function public.partner_withdrawal_request_json(p_request public.partner_withdrawals)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',p_request.id,'partnerId',p_request.partner_id,
    'partnerName',(select studio_name from public.partners where id=p_request.partner_id),
    'requestedAmount',p_request.requested_amount,'feeAmount',p_request.fee_amount,'netAmount',p_request.net_amount,'currency','VND',
    'bank',jsonb_build_object('bankName',p_request.bank_name,'accountNumber',p_request.account_number,'accountHolder',p_request.account_holder),
    'status',p_request.status,'createdAt',p_request.created_at,'processingAt',p_request.processing_at,'completedAt',p_request.completed_at,
    'processingAdmin',p_request.processing_administrator,'transferReference',p_request.transfer_reference,'reason',p_request.reason,
    'hasReceipt',public.is_cardora_admin() and p_request.receipt_object is not null,
    'reconciliationRequired',p_request.reconciliation_required or (p_request.status='processing' and (
      (select status from public.partners where id=p_request.partner_id)<>'active' or
      (public.partner_withdrawal_balance(p_request.partner_id)->>'available')::bigint<0)),
    'history',(select coalesce(jsonb_agg(jsonb_build_object('from',from_status,'to',to_status,'at',created_at,
      'actor',actor,'reason',reason,'acknowledged',acknowledged) order by created_at,id),'[]') from public.partner_withdrawal_events where withdrawal_id=p_request.id))
$$;
