-- Referral visibility never delegates access to a Client's account or invitations.
create function public.read_partner_referred_customers(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not public.is_cardora_admin()
    and not public.is_active_partner_owner(p_partner,(select auth.uid())) then
    raise exception 'Partner customer access denied' using errcode='42501';
  end if;
  with customers as (
    select user_id from public.partner_referral_attributions where partner_id=p_partner
    union
    select p.user_id from public.partner_payment_attributions a
      join public.payment_orders p on p.id=a.payment_order_id
      where a.partner_id=p_partner and a.source='referral'
  ), earned as (
    select p.user_id,
      sum(l.eligible_amount)::bigint as eligible_sales,
      sum(l.amount)::bigint as earned_commissions,
      count(*) as attributed_orders
    from public.partner_commission_ledger l
      join public.payment_orders p on p.id=l.payment_order_id
    where l.partner_id=p_partner and l.source='referral' and l.kind='credit'
      and not exists(select 1 from public.partner_commission_ledger r where r.reverses_id=l.id)
    group by p.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',pg_catalog.md5(p_partner::text||':'||c.user_id::text),
    'attributedAt',a.attributed_at,'expiresAt',a.expires_at,
    'eligibleSales',coalesce(e.eligible_sales,0),
    'earnedCommissions',coalesce(e.earned_commissions,0),
    'attributedOrders',coalesce(e.attributed_orders,0)
  ) order by a.attributed_at desc nulls last,c.user_id),'[]'::jsonb) into result
  from customers c
    left join public.partner_referral_attributions a on a.user_id=c.user_id and a.partner_id=p_partner
    left join earned e on e.user_id=c.user_id;
  return result;
end $$;
revoke all on function public.read_partner_referred_customers(uuid) from public,anon,service_role;
grant execute on function public.read_partner_referred_customers(uuid) to authenticated;
