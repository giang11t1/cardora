-- DATABASE-OWNER OPERATOR SCRIPT, NOT A PUBLIC RPC OR A MIGRATION.
-- Run partner_commission_order_diagnostic.sql first. Obtain a fresh authenticated
-- PayOS GET response and separately confirm no refund/reversal with the merchant.
-- Fill the review fields only after explicit financial approval. Keep the receipt
-- in restricted operator records; only its SHA-256 fingerprint is stored here.
-- ROLLBACK is intentional. Change it to COMMIT only for approved execution.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $review$
declare
  reviewed boolean := false;
  reviewer uuid := null; -- Existing Cardora administrator who approved this exact adjustment.
  receipt_sha256 text := null; -- SHA-256 of the retained genuine PayOS evidence.
  provider_checked_at timestamptz := null; -- Fresh evidence, no older than 15 minutes.
  provider_link_id text := null; -- Exact id from the authenticated PayOS GET response.
  provider_reference text := null; -- Exact matching transaction reference.
  provider_paid_amount integer := null;
  provider_remaining_amount integer := null;
  provider_status text := null;
  no_refund_or_reversal_confirmed boolean := false;
  intended_live_commission_approved boolean := false;
  target constant uuid := 'e752bf3f-c720-4222-9713-e054966c25e0';
  payment public.payment_orders;
  attribution public.partner_payment_attributions;
  credit public.partner_commission_ledger;
  audit_key text;
begin
  if session_user not in ('postgres', 'supabase_admin') then
    raise exception 'An authorized database-owner operator session is required' using errcode='42501';
  end if;
  if not reviewed or reviewer is null
    or not exists(select 1 from public.cardora_admins where user_id=reviewer)
    or receipt_sha256 is null or receipt_sha256 !~ '^[a-f0-9]{64}$'
    or provider_checked_at is null or provider_checked_at > clock_timestamp()
    or provider_checked_at < clock_timestamp()-interval '15 minutes'
    or provider_link_id is null or btrim(provider_link_id)=''
    or provider_reference is distinct from '6cc49ad0-a03d-48ce-bbbf-d3d7314469c7'
    or provider_paid_amount is distinct from 249000
    or provider_remaining_amount is distinct from 0 or provider_status is distinct from 'PAID'
    or not no_refund_or_reversal_confirmed or not intended_live_commission_approved then
    raise exception 'Fresh provider evidence and explicit administrator financial review are required';
  end if;
  select * into payment from public.payment_orders where id=target for update;
  if not found then raise exception 'Exact reviewed order not found'; end if;
  select * into attribution from public.partner_payment_attributions where payment_order_id=target;
  if not found then raise exception 'Missing immutable attribution; historical rates must not be invented'; end if;
  if payment.invitation_id is distinct from '6b841243-0103-46b8-9a5e-5ef0e34a2692'::uuid
    or payment.provider_order_code is distinct from 42642753281783::bigint
    or payment.provider is distinct from 'payos'
    or payment.provider_payment_link_id is distinct from provider_link_id
    or payment.amount is distinct from 249000 or payment.currency is distinct from 'VND'
    or payment.plan_key is distinct from 'premium' or payment.publication_id is null
    or payment.status is distinct from 'paid' or payment.fulfillment_status is distinct from 'completed'
    or payment.paid_at is null or payment.fulfilled_at is null
    or attribution.partner_id is distinct from '3709cb38-5c17-4bee-8ab2-a187f8df46d0'::uuid
    or attribution.source is distinct from 'direct_sale' or attribution.rate_bps is distinct from 2000
    or attribution.eligible_amount is distinct from 249000 or attribution.currency is distinct from 'VND'
    or attribution.plan_key is distinct from 'premium'
    or not exists(select 1 from public.partner_invitations b where b.invitation_id=payment.invitation_id
      and b.partner_id=attribution.partner_id)
    or not exists(select 1 from public.payment_events e where e.payment_order_id=target and e.event_type='payment.verified')
    or exists(select 1 from public.payment_events e where e.payment_order_id=target
      and e.event_type in ('payment.late','payment.reconciliation'))
    or exists(select 1 from public.partner_commission_ledger l where l.payment_order_id=target and l.kind='reversal') then
    raise exception 'Reviewed payment/attribution/evidence differs or requires reconciliation; no changes made';
  end if;
  perform public.lock_partner_finances(attribution.partner_id);
  -- The existing pending-only RPC is deliberately not broadened or called here.
  -- This exception is scoped to one reviewed paid order inside the same transaction.
  insert into public.partner_live_checkouts(payment_order_id) values(target) on conflict do nothing;
  perform public.record_partner_commission(target);
  select * into credit from public.partner_commission_ledger where payment_order_id=target and kind='credit';
  if not found or credit.partner_id is distinct from attribution.partner_id
    or credit.rate_bps is distinct from 2000 or credit.eligible_amount is distinct from 249000
    or credit.amount is distinct from 49800 or credit.earned_at is distinct from payment.fulfilled_at
    or credit.source is distinct from 'direct_sale' or credit.plan_key is distinct from 'premium' then
    raise exception 'Expected unique 49,800 VND credit was not recorded; entire transaction will roll back';
  end if;
  audit_key := 'partner:commission-review:'||target||':'||reviewer||':'||receipt_sha256;
  perform public.record_payment_event(target,audit_key,'partner.commission.historical_review');
  raise notice 'Reviewed credit is 49800 VND; earned_at %, credit %. Transaction is uncommitted.',credit.earned_at,credit.id;
end $review$;

select l.id, l.kind, l.eligible_amount, l.rate_bps, l.amount, l.earned_at,
  h.holding_days, h.available_at, public.partner_withdrawal_balance(l.partner_id) as authoritative_balance
from public.partner_commission_ledger l
join public.partner_commission_holds h on h.credit_id=l.id
where l.payment_order_id='e752bf3f-c720-4222-9713-e054966c25e0'::uuid;

rollback;
