-- Run with an authorized database-owner session in the Supabase SQL Editor.
-- Read-only: no recovery RPCs, payment requests, grants or financial mutations.
-- Change only the UUID in target when inspecting another order.
begin transaction isolation level repeatable read read only;

with target as (
  select 'e752bf3f-c720-4222-9713-e054966c25e0'::uuid as order_id
), evidence as (
  select p.id, p.invitation_id, p.publication_id, p.provider_order_code,
    p.provider, p.provider_payment_link_id is not null as has_provider_link,
    p.plan_key, p.amount, p.currency, p.status, p.fulfillment_status,
    p.created_at, p.paid_at, p.fulfilled_at,
    a.payment_order_id as attribution_id, a.partner_id as attributed_partner_id,
    a.source as attribution_source, a.rate_bps as original_rate_bps,
    a.eligible_amount as snapshotted_amount, a.currency as snapshotted_currency,
    a.plan_key as snapshotted_plan, a.created_at as attribution_created_at,
    referral.partner_id as currently_bound_referral_partner_id,
    referral.attributed_at as referral_first_touch_at,
    referral.expires_at as referral_expires_at,
    visit.created_at as referral_visit_created_at,
    visit.expires_at as referral_visit_expires_at,
    referral.attributed_at <= p.created_at and referral.expires_at > p.created_at
      as current_binding_window_covers_order,
    referrer.studio_name as currently_bound_referrer_studio,
    referrer.referral_code as currently_bound_referrer_code,
    referrer.status as currently_bound_referrer_status,
    -- An expired binding may have been replaced since checkout. It is not historical proof.
    'Current binding is not binding history; only the immutable payment snapshot proves the checkout recipient and rate'
      as referral_history_limit,
    c.payment_order_id is not null as commissionable_checkout_marker,
    c.created_at as marker_created_at,
    exists(select 1 from public.payment_events e
      where e.payment_order_id = p.id and e.event_type = 'payment.verified') as verified_event,
    exists(select 1 from public.payment_events e
      where e.payment_order_id = p.id and e.event_type in ('payment.late', 'payment.reconciliation')) as unresolved_event,
    exists(select 1 from public.partner_commission_ledger l
      where l.payment_order_id = p.id and l.kind = 'credit') as existing_credit,
    b.partner_id as business_partner_id, b.customer_id,
    s.studio_name, s.referral_code as attributed_partner_code, s.status as current_partner_status,
    s.approved_at, s.suspended_at,
    s.commission_rate_bps as current_partner_override_bps,
    settings.default_rate_bps as current_default_bps
  from target t
  join public.payment_orders p on p.id = t.order_id
  left join public.partner_payment_attributions a on a.payment_order_id = p.id
  left join public.partner_referral_attributions referral on referral.user_id = p.user_id
  left join public.partner_referral_visits visit on visit.token = referral.token
  left join public.partners referrer on referrer.id = referral.partner_id
  left join public.partner_live_checkouts c on c.payment_order_id = p.id
  left join public.partner_invitations b on b.invitation_id = p.invitation_id
  left join public.partners s on s.id = coalesce(a.partner_id, b.partner_id)
  cross join public.partner_commission_settings settings
)
select *,
  -- Attribution is snapshotted only for an active partner at order insertion.
  -- Current status/approval metadata alone cannot reconstruct status history.
  case when attribution_id is not null then 'active at snapshot (trigger invariant)'
    else 'not established; do not infer from current status' end as partner_status_at_checkout_evidence,
  'No persisted NODE_ENV/checkout-mode column; marker absence alone does not identify mock vs genuine PayOS' as checkout_mode_limit,
  (snapshotted_amount::bigint * original_rate_bps) / 10000 as expected_original_commission_vnd,
  case
    when attribution_id is null then 'BLOCKED: missing immutable attribution; do not invent a rate'
    when not commissionable_checkout_marker then 'BLOCKED: missing explicit commissionable checkout marker'
    when status <> 'paid' or fulfillment_status <> 'completed' or fulfilled_at is null then 'BLOCKED: incomplete payment/fulfillment'
    when provider <> 'payos' or not has_provider_link or not verified_event then 'BLOCKED: missing trusted PayOS evidence'
    when amount <> snapshotted_amount or currency <> snapshotted_currency then 'BLOCKED: attribution/payment mismatch'
    when existing_credit then 'CREDIT EXISTS: inspect reversals and dashboard totals'
    else 'ELIGIBLE MISSING CREDIT: existing trusted recovery candidate'
  end as current_recording_gate,
  case when unresolved_event then 'REVIEW: unresolved payment event; reverify before administrator action'
    else 'No recorded late/reconciliation event' end as reconciliation_review
from evidence;

-- Event metadata is not a provider receipt or an independently verified mode.
-- Deliberately omit event payloads, bank accounts, tokens and provider credentials.
select e.id, e.event_type, e.created_at
from public.payment_events e
where e.payment_order_id = 'e752bf3f-c720-4222-9713-e054966c25e0'::uuid
order by e.created_at, e.id;

select r.payment_order_id, r.attempted_at, r.attempts, r.failure_code
from public.partner_commission_recovery_attempts r
where r.payment_order_id = 'e752bf3f-c720-4222-9713-e054966c25e0'::uuid;

select l.id, l.payment_order_id, l.partner_id, l.source, l.plan_key,
  l.eligible_amount, l.rate_bps, l.amount, l.kind, l.reverses_id,
  l.created_at, l.earned_at, h.holding_days, h.available_at
from public.partner_commission_ledger l
left join public.partner_commission_holds h on h.credit_id = l.id
where l.payment_order_id = 'e752bf3f-c720-4222-9713-e054966c25e0'::uuid
order by l.created_at, l.id;

-- Financial totals use the same authoritative function as the workspace.
select a.partner_id, public.partner_withdrawal_balance(a.partner_id) as balance
from public.partner_payment_attributions a
where a.payment_order_id = 'e752bf3f-c720-4222-9713-e054966c25e0'::uuid;

-- Verify the hosted function definitions instead of assuming local parity.
select p.proname, pg_get_functiondef(p.oid) as deployed_definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('snapshot_partner_payment_attribution',
    'mark_partner_live_checkout', 'record_partner_commission',
    'record_completed_partner_commission', 'reconcile_partner_commissions');

rollback;
