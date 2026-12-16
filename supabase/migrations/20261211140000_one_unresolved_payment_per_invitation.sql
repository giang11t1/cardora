-- Cross-device protection: unresolved and paid orders must be reconciled before
-- another order can be created for the same invitation.
create unique index payment_orders_one_unresolved_invitation_idx
  on public.payment_orders (invitation_id)
  where status in ('pending', 'paid');
