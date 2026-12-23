create function public.read_partner_inventory(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare referred jsonb; invitations jsonb; direct_customers bigint; direct_invitations bigint;
begin
  if not public.is_cardora_admin()
    and not public.is_active_partner_owner(p_partner,(select auth.uid())) then
    raise exception 'Partner inventory access denied' using errcode='42501';
  end if;
  referred := public.read_partner_referred_customers(p_partner);
  select count(*) into direct_customers from public.partner_customers
    where partner_id=p_partner and not archived;
  -- Each publication is a separate invitation; its source draft is not another.
  select coalesce(sum(greatest(1,(
    select count(*) from public.invitation_publications p where p.invitation_id=b.invitation_id
  ))),0) into direct_invitations
    from public.partner_invitations b where b.partner_id=p_partner;
  with eligible as (
    select p.publication_id,
      sum(l.eligible_amount)::bigint as eligible_sales,
      sum(l.amount)::bigint as earned_commissions,
      min(p.paid_at) as purchased_at
    from public.partner_commission_ledger l
      join public.payment_orders p on p.id=l.payment_order_id
    where l.partner_id=p_partner and l.source='referral' and l.kind='credit'
      and p.status='paid' and p.fulfillment_status='completed'
      and not exists(select 1 from public.partner_commission_ledger r where r.reverses_id=l.id)
    group by p.publication_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',pg_catalog.md5(p_partner::text||':publication:'||p.id::text),
    'plan',ent.package_id,
    'status',case when p.expires_at<=now() or ent.expires_at<=now() then 'expired'
      else p.status end,
    'purchasedAt',e.purchased_at,
    'eligibleSales',e.eligible_sales,'earnedCommissions',e.earned_commissions
  ) order by e.purchased_at desc,p.id),'[]'::jsonb) into invitations
    from eligible e join public.invitation_publications p on p.id=e.publication_id
    join public.invitation_publication_entitlements ent on ent.publication_id=p.id;
  return jsonb_build_object(
    'counts',jsonb_build_object(
      'directCustomers',direct_customers,'referredCustomers',jsonb_array_length(referred),
      'customers',direct_customers+jsonb_array_length(referred),
      'directInvitations',direct_invitations,'referredInvitations',jsonb_array_length(invitations),
      'invitations',direct_invitations+jsonb_array_length(invitations)),
    'referrals',referred,'referredInvitations',invitations);
end $$;
revoke all on function public.read_partner_inventory(uuid) from public,anon,service_role;
grant execute on function public.read_partner_inventory(uuid) to authenticated;
