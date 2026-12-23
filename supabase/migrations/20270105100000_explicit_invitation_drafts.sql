-- Historical drafts have unknown intent and remain visible.
alter table public.invitations add column if not exists explicitly_saved boolean not null default true;
grant insert (explicitly_saved), update (explicitly_saved) on public.invitations to authenticated;

create or replace function public.create_partner_invitation(p_partner_id uuid,p_customer_id uuid,p_invitation_id uuid,
  p_template text,p_content jsonb,p_theme jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare customer public.partner_customers; existing public.partner_invitations;
begin
  perform 1 from public.partners where id=p_partner_id for share;
  if not public.is_active_partner_owner(p_partner_id,auth.uid()) then
    raise exception 'Active founding owner required' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_invitation_id::text,29100000));
  select * into existing from public.partner_invitations where invitation_id=p_invitation_id;
  if found then
    if existing.partner_id=p_partner_id and existing.customer_id=p_customer_id then return p_invitation_id; end if;
    raise exception 'Invitation identity conflict' using errcode='23505';
  end if;
  select * into customer from public.partner_customers where id=p_customer_id and partner_id=p_partner_id for share;
  if not found or customer.archived then raise exception 'Active customer required' using errcode='P0002'; end if;
  if coalesce(char_length(p_template),0) not between 1 and 100 or jsonb_typeof(p_content) is distinct from 'object'
    or jsonb_typeof(p_theme) is distinct from 'object' or p_content->>'version' is distinct from '1'
    or p_content#>>'{wedding,id}' is distinct from p_invitation_id::text
    or jsonb_typeof(p_content->'draft') is distinct from 'object'
    or jsonb_typeof(p_content#>'{wedding,couple,bride}') is distinct from 'object'
    or jsonb_typeof(p_content#>'{wedding,couple,groom}') is distinct from 'object'
    or (customer.wedding_date is not null and p_content#>>'{draft,date}' is distinct from customer.wedding_date::text)
    then raise exception 'Invalid invitation' using errcode='22023'; end if;
  p_content := jsonb_set(p_content,'{draft,brideName}',to_jsonb(customer.bride_name));
  p_content := jsonb_set(p_content,'{draft,groomName}',to_jsonb(customer.groom_name));
  p_content := jsonb_set(p_content,'{wedding,couple,bride,name}',to_jsonb(customer.bride_name));
  p_content := jsonb_set(p_content,'{wedding,couple,bride,fullName}',to_jsonb(customer.bride_name));
  p_content := jsonb_set(p_content,'{wedding,couple,groom,name}',to_jsonb(customer.groom_name));
  p_content := jsonb_set(p_content,'{wedding,couple,groom,fullName}',to_jsonb(customer.groom_name));
  insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration,explicitly_saved)
    values(p_invitation_id,auth.uid(),p_template,left(customer.bride_name || ' & ' || customer.groom_name,200),p_content,p_theme,false);
  insert into public.partner_invitations(invitation_id,partner_id,customer_id)
    values(p_invitation_id,p_partner_id,p_customer_id);
  return p_invitation_id;
end $$;

create or replace function public.read_partner_inventory(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare referred jsonb; invitations jsonb; customer_counts jsonb; direct_customers bigint; direct_invitations bigint;
begin
  if not public.is_cardora_admin()
    and not public.is_active_partner_owner(p_partner,(select auth.uid())) then
    raise exception 'Partner inventory access denied' using errcode='42501';
  end if;
  referred := public.read_partner_referred_customers(p_partner);
  select count(*) into direct_customers from public.partner_customers
    where partner_id=p_partner and not archived;
  with direct as (
    select b.customer_id, case when count(p.id)>0 then count(p.id)
      when i.explicitly_saved and i.status='draft' then 1 else 0 end as visible_count
    from public.partner_invitations b
    join public.invitations i on i.id=b.invitation_id
    left join public.invitation_publications p on p.invitation_id=i.id
    where b.partner_id=p_partner
    group by b.invitation_id,b.customer_id,i.explicitly_saved,i.status
  ), per_customer as (
    select customer_id,sum(visible_count)::bigint as total from direct group by customer_id
  )
  select coalesce(sum(total),0),coalesce(jsonb_object_agg(customer_id,total),'{}'::jsonb)
    into direct_invitations,customer_counts from per_customer;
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
    'status',case when p.expires_at<=now() or ent.expires_at<=now() then 'expired' else p.status end,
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
    'customerInvitationCounts',customer_counts,
    'referrals',referred,'referredInvitations',invitations);
end $$;
