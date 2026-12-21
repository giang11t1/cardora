-- READ ONLY. Replace the numeric order code below with the PayOS order code.
-- Inspect the exact order, pending operation, publication and entitlement.
-- Do not infer a relationship from invitation_id alone or run repair SQL
-- without confirming identity, slug, owner, plan, payment and snapshot.
with target as (
  select * from public.payment_orders where provider = 'payos' and provider_order_code = 13160840967443
)
select
  o.id as order_id, o.provider_order_code, o.user_id as owner_id, o.invitation_id,
  o.wedding_slug as order_slug, o.plan_key as order_plan, o.amount, o.status as payment_status,
  o.paid_at, o.fulfillment_status, o.fulfilled_at, o.publication_id as order_publication_id,
  op.id as operation_id, op.status as operation_status, op.slug as operation_slug,
  op.plan_key as operation_plan, op.owner_id = o.user_id as operation_owner_matches,
  op.invitation_id = o.invitation_id as operation_invitation_matches,
  op.publication_id as operation_publication_id, op.expires_at as operation_expires_at,
  op.assets_protected_at, op.content_snapshot->>'title' as reserved_title,
  p.id as publication_id, p.slug as publication_slug, p.status as publication_status,
  p.legacy, p.published_at, p.expires_at as publication_expires_at,
  p.published_snapshot->>'title' as publication_title,
  e.publication_id as entitlement_publication_id, e.package_id as entitlement_plan,
  e.status as entitlement_status, e.expires_at as entitlement_expires_at,
  exists(select 1 from public.payment_events v where v.payment_order_id=o.id and v.event_type='payment.verified') as verified_event,
  exists(select 1 from public.payment_events v where v.payment_order_id=o.id and v.event_type in ('payment.late','payment.reconciliation')) as reconciliation_required
from target o
left join public.pending_publication_operations op on op.payment_order_id=o.id
left join public.invitation_publications p on p.id=o.publication_id
  and p.invitation_id=o.invitation_id and p.owner_id=o.user_id
left join public.invitation_publication_entitlements e on e.invitation_id=o.invitation_id
  and e.owner_id=o.user_id and e.source='payment'
  and (e.publication_id=p.id or (p.legacy and e.publication_id is null))
order by e.created_at desc;
