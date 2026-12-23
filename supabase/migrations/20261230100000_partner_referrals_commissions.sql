create table public.partner_commission_settings (
  singleton boolean primary key default true check(singleton),
  default_rate_bps integer not null default 3000 check(default_rate_bps between 0 and 10000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete restrict
);
insert into public.partner_commission_settings(singleton) values(true);
alter table public.partners add column commission_rate_bps integer check(commission_rate_bps between 0 and 10000);
create table public.partner_commission_rate_audit (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid references public.partners(id) on delete restrict,
  previous_rate_bps integer,
  rate_bps integer check(rate_bps between 0 and 10000),
  administrator_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create table public.partner_referral_visits (
  token uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '30 days',
  check(expires_at=created_at+interval '30 days')
);
create index partner_referral_visits_expiry on public.partner_referral_visits(expires_at);
create table public.partner_referral_attributions (
  user_id uuid primary key references auth.users(id) on delete restrict,
  token uuid not null references public.partner_referral_visits(token) on delete restrict,
  partner_id uuid not null references public.partners(id) on delete restrict,
  attributed_at timestamptz not null,
  expires_at timestamptz not null
);
create table public.partner_payment_attributions (
  payment_order_id uuid primary key references public.payment_orders(id) on delete restrict,
  partner_id uuid not null references public.partners(id) on delete restrict,
  source text not null check(source in ('referral','direct_sale')),
  eligible_amount integer not null check(eligible_amount>0),
  rate_bps integer not null check(rate_bps between 0 and 10000),
  currency text not null check(currency='VND'),
  plan_key text not null check(plan_key in ('basic','premium','luxury')),
  created_at timestamptz not null default now()
);
create index partner_payment_attributions_partner on public.partner_payment_attributions(partner_id,created_at desc);
create table public.partner_commission_recovery_attempts (
  payment_order_id uuid primary key references public.partner_payment_attributions(payment_order_id) on delete restrict,
  attempted_at timestamptz not null default now(),
  attempts integer not null default 1 check(attempts>0),
  failure_code text not null check(char_length(failure_code) between 1 and 64)
);
alter table public.partner_commission_recovery_attempts enable row level security;
revoke all on public.partner_commission_recovery_attempts from public,anon,authenticated,service_role;
create table public.partner_live_checkouts (
  payment_order_id uuid primary key references public.payment_orders(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table public.partner_live_checkouts enable row level security;
revoke all on public.partner_live_checkouts from public,anon,authenticated,service_role;
create table public.partner_commission_ledger (
  id uuid primary key default gen_random_uuid(),
  payment_order_id uuid not null references public.partner_payment_attributions(payment_order_id) on delete restrict,
  partner_id uuid not null references public.partners(id) on delete restrict,
  source text not null check(source in ('referral','direct_sale')),
  plan_key text not null check(plan_key in ('basic','premium','luxury')),
  eligible_amount integer not null check(eligible_amount>0),
  rate_bps integer not null check(rate_bps between 0 and 10000),
  amount bigint not null,
  currency text not null check(currency='VND'),
  kind text not null check(kind in ('credit','reversal')),
  reverses_id uuid unique references public.partner_commission_ledger(id) on delete restrict,
  reason text,
  administrator_id uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  earned_at timestamptz not null,
  check((kind='credit' and amount>=0 and reverses_id is null and administrator_id is null and reason is null)
    or (kind='reversal' and amount<=0 and reverses_id is not null and administrator_id is not null and char_length(btrim(reason)) between 1 and 1000))
);
create unique index partner_commission_one_credit on public.partner_commission_ledger(payment_order_id) where kind='credit';
create index partner_commission_partner_date on public.partner_commission_ledger(partner_id,created_at desc,id);
alter table public.partner_commission_settings enable row level security;
alter table public.partner_commission_rate_audit enable row level security;
alter table public.partner_referral_visits enable row level security;
alter table public.partner_referral_attributions enable row level security;
alter table public.partner_payment_attributions enable row level security;
alter table public.partner_commission_ledger enable row level security;
revoke all on public.partner_commission_settings,public.partner_commission_rate_audit,
  public.partner_referral_visits,public.partner_referral_attributions,public.partner_payment_attributions,
  public.partner_commission_ledger from public,anon,authenticated,service_role;
grant select on public.partner_commission_settings,public.partner_commission_rate_audit,
  public.partner_commission_ledger to authenticated;
create policy "Read default commission rate" on public.partner_commission_settings for select to authenticated using(true);
create policy "Admins read rate audit" on public.partner_commission_rate_audit for select to authenticated using(public.is_cardora_admin());
create policy "Owners and admins read scoped commission ledger" on public.partner_commission_ledger for select to authenticated
  using(public.is_cardora_admin() or public.is_active_partner_owner(partner_id,(select auth.uid())));

create function public.immutable_partner_financial_record()
returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Financial records are append-only' using errcode='42501'; end $$;
revoke all on function public.immutable_partner_financial_record() from public,anon,authenticated,service_role;
create trigger immutable_partner_ledger before update or delete on public.partner_commission_ledger for each row execute function public.immutable_partner_financial_record();
create trigger immutable_partner_payment_attribution before update or delete on public.partner_payment_attributions for each row execute function public.immutable_partner_financial_record();
create trigger immutable_partner_referral_visit before update or delete on public.partner_referral_visits for each row execute function public.immutable_partner_financial_record();
create trigger immutable_partner_rate_audit before update or delete on public.partner_commission_rate_audit for each row execute function public.immutable_partner_financial_record();
create trigger immutable_partner_live_checkout before update or delete on public.partner_live_checkouts for each row execute function public.immutable_partner_financial_record();
create function public.mark_partner_live_checkout(p_order uuid,p_user uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.payment_orders where id=p_order and user_id=p_user and status='pending') then
    raise exception 'Pending order required' using errcode='P0002'; end if;
  insert into public.partner_live_checkouts(payment_order_id) values(p_order) on conflict do nothing;
end $$;
revoke all on function public.mark_partner_live_checkout(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mark_partner_live_checkout(uuid,uuid) to service_role;

-- Opaque, server-issued bearer tokens; no browser table or RPC privileges.
create function public.issue_partner_referral(p_code text,p_existing uuid,p_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare visit public.partner_referral_visits; selected uuid;
begin
  select * into visit from public.partner_referral_visits where token=p_existing and expires_at>now();
  if found then return jsonb_build_object('token',visit.token,'expiresAt',visit.expires_at); end if;
  select p.id into selected from public.partners p where p.referral_code=p_code and p.status='active'
    and (p_user is null or (p.created_by<>p_user and not exists(select 1 from public.partners where created_by=p_user)));
  if selected is null then return null; end if;
  insert into public.partner_referral_visits(partner_id) values(selected) returning * into visit;
  return jsonb_build_object('token',visit.token,'expiresAt',visit.expires_at);
end $$;
revoke all on function public.issue_partner_referral(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.issue_partner_referral(text,uuid,uuid) to service_role;
create function public.bind_partner_referral(p_token uuid,p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare visit public.partner_referral_visits;
begin
  select v.* into visit from public.partner_referral_visits v join public.partners p on p.id=v.partner_id
    where v.token=p_token and v.expires_at>now() and p.status='active' and p.created_by<>p_user
      and not exists(select 1 from public.partners where created_by=p_user);
  if not found then return false; end if;
  -- Serialize first-touch decisions for the same Auth account across devices.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,30100000));
  insert into public.partner_referral_attributions(user_id,token,partner_id,attributed_at,expires_at)
    values(p_user,visit.token,visit.partner_id,visit.created_at,visit.expires_at)
    on conflict(user_id) do update set token=excluded.token,partner_id=excluded.partner_id,
      attributed_at=excluded.attributed_at,expires_at=excluded.expires_at
      where public.partner_referral_attributions.expires_at<=now();
  return true;
end $$;
revoke all on function public.bind_partner_referral(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bind_partner_referral(uuid,uuid) to service_role;

create function public.snapshot_partner_payment_attribution()
returns trigger language plpgsql security definer set search_path='' as $$
declare selected uuid; attribution_source text; rate integer; business boolean;
begin
  select partner_id into selected from public.partner_invitations where invitation_id=new.invitation_id;
  business:=found;
  if business then
    attribution_source:='direct_sale';
    if not public.is_active_partner_owner(selected,new.user_id) then return new; end if;
  else
    if exists(select 1 from public.partners where created_by=new.user_id) then return new; end if;
    select a.partner_id into selected from public.partner_referral_attributions a join public.partners p on p.id=a.partner_id
      where a.user_id=new.user_id and a.expires_at>now() and p.created_by<>new.user_id;
    attribution_source:='referral';
  end if;
  if selected is null then return new; end if;
  select coalesce(p.commission_rate_bps,s.default_rate_bps) into rate from public.partners p
    cross join public.partner_commission_settings s where p.id=selected and p.status='active' for share of p,s;
  if rate is null then return new; end if;
  insert into public.partner_payment_attributions(payment_order_id,partner_id,source,eligible_amount,rate_bps,currency,plan_key)
    values(new.id,selected,attribution_source,new.amount,rate,new.currency,new.plan_key);
  return new;
end $$;
revoke all on function public.snapshot_partner_payment_attribution() from public,anon,authenticated,service_role;
create trigger snapshot_partner_payment after insert on public.payment_orders for each row execute function public.snapshot_partner_payment_attribution();

-- Verified state and completed fulfillment are authoritative, not client callbacks.
create function public.record_partner_commission(p_order uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare attribution public.partner_payment_attributions; payment public.payment_orders;
begin
  select * into attribution from public.partner_payment_attributions where payment_order_id=p_order;
  if not found then return false; end if;
  select * into payment from public.payment_orders where id=p_order for update;
  if payment.status<>'paid' or payment.fulfillment_status<>'completed' or payment.fulfilled_at is null
    or payment.provider<>'payos' or payment.provider_payment_link_id is null
    or not exists(select 1 from public.partner_live_checkouts where payment_order_id=p_order)
    or not exists(select 1 from public.payment_events where payment_order_id=p_order and event_type='payment.verified')
    or payment.amount<>attribution.eligible_amount or payment.currency<>attribution.currency then return false; end if;
  insert into public.partner_commission_ledger(payment_order_id,partner_id,source,plan_key,eligible_amount,rate_bps,amount,currency,kind,earned_at)
    values(p_order,attribution.partner_id,attribution.source,attribution.plan_key,attribution.eligible_amount,attribution.rate_bps,
      (attribution.eligible_amount::bigint*attribution.rate_bps)/10000,'VND','credit',payment.fulfilled_at)
    on conflict(payment_order_id) where kind='credit' do nothing;
  return found;
end $$;
revoke all on function public.record_partner_commission(uuid) from public,anon,authenticated;
grant execute on function public.record_partner_commission(uuid) to service_role;
create function public.record_completed_partner_commission()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='paid' and new.fulfillment_status='completed' then
    begin perform public.record_partner_commission(new.id);
    exception when others then
      -- Attribution + completed payment remain a durable reconciliation candidate.
      raise warning 'Partner commission deferred for order %, SQLSTATE %',new.id,sqlstate;
    end;
  end if;
  return new;
end $$;
revoke all on function public.record_completed_partner_commission() from public,anon,authenticated,service_role;
create trigger record_completed_partner_commission after update of status,fulfillment_status on public.payment_orders
  for each row execute function public.record_completed_partner_commission();
create function public.reconcile_partner_commissions(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path='' as $$
declare candidate record; credited integer:=0; failed integer:=0;
begin
  if p_limit not between 1 and 1000 then raise exception 'Invalid batch size' using errcode='22023'; end if;
  for candidate in select a.payment_order_id from public.partner_payment_attributions a join public.payment_orders p on p.id=a.payment_order_id
    left join public.partner_commission_recovery_attempts r on r.payment_order_id=p.id
    where p.status='paid' and p.fulfillment_status='completed' and exists(select 1 from public.partner_live_checkouts c where c.payment_order_id=p.id)
      and exists(select 1 from public.payment_events e where e.payment_order_id=p.id and e.event_type='payment.verified')
      and not exists(select 1 from public.partner_commission_ledger l where l.payment_order_id=p.id and l.kind='credit')
    -- Rotate failed candidates behind untouched orders rather than starving later credits.
    order by r.attempted_at nulls first,p.fulfilled_at,p.id limit p_limit
  loop
    begin
      if public.record_partner_commission(candidate.payment_order_id) then credited:=credited+1;
      elsif not exists(select 1 from public.partner_commission_ledger where payment_order_id=candidate.payment_order_id and kind='credit') then
        failed:=failed+1; raise warning 'Commission candidate requires review for order %',candidate.payment_order_id;
        insert into public.partner_commission_recovery_attempts(payment_order_id,failure_code)
          values(candidate.payment_order_id,'requires_review')
          on conflict(payment_order_id) do update set attempted_at=clock_timestamp(),
            attempts=public.partner_commission_recovery_attempts.attempts+1,failure_code=excluded.failure_code;
      end if;
    exception when others then
      failed:=failed+1; raise warning 'Commission reconciliation failed for order %, SQLSTATE %',candidate.payment_order_id,sqlstate;
      insert into public.partner_commission_recovery_attempts(payment_order_id,failure_code)
        values(candidate.payment_order_id,sqlstate)
        on conflict(payment_order_id) do update set attempted_at=clock_timestamp(),
          attempts=public.partner_commission_recovery_attempts.attempts+1,failure_code=excluded.failure_code;
    end;
  end loop;
  return jsonb_build_object('credited',credited,'failed',failed);
end $$;
revoke all on function public.reconcile_partner_commissions(integer) from public,anon,authenticated;
grant execute on function public.reconcile_partner_commissions(integer) to service_role;

create function public.set_partner_commission_rate(p_partner uuid,p_rate integer)
returns void language plpgsql security definer set search_path='' as $$
declare previous integer;
begin
  if not public.is_cardora_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_rate is not null and p_rate not between 0 and 10000 then raise exception 'Invalid rate' using errcode='22023'; end if;
  select commission_rate_bps into previous from public.partners where id=p_partner for update;
  if not found then raise exception 'Partner not found' using errcode='P0002'; end if;
  if previous is not distinct from p_rate then return; end if;
  update public.partners set commission_rate_bps=p_rate where id=p_partner;
  insert into public.partner_commission_rate_audit(partner_id,previous_rate_bps,rate_bps,administrator_id)
    values(p_partner,previous,p_rate,auth.uid());
end $$;
revoke all on function public.set_partner_commission_rate(uuid,integer) from public,anon,service_role;
grant execute on function public.set_partner_commission_rate(uuid,integer) to authenticated;
create function public.set_default_partner_commission_rate(p_rate integer)
returns void language plpgsql security definer set search_path='' as $$
declare previous integer;
begin
  if not public.is_cardora_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_rate is null or p_rate not between 0 and 10000 then raise exception 'Invalid rate' using errcode='22023'; end if;
  select default_rate_bps into previous from public.partner_commission_settings for update;
  if previous=p_rate then return; end if;
  update public.partner_commission_settings set default_rate_bps=p_rate,updated_by=auth.uid(),updated_at=now();
  insert into public.partner_commission_rate_audit(previous_rate_bps,rate_bps,administrator_id) values(previous,p_rate,auth.uid());
end $$;
revoke all on function public.set_default_partner_commission_rate(integer) from public,anon,service_role;
grant execute on function public.set_default_partner_commission_rate(integer) to authenticated;
create function public.reverse_partner_commission(p_credit uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare credit public.partner_commission_ledger; reversal uuid;
begin
  if not public.is_cardora_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000 then raise exception 'Reason required' using errcode='22023'; end if;
  select * into credit from public.partner_commission_ledger where id=p_credit and kind='credit' for update;
  if not found then raise exception 'Credit not found' using errcode='P0002'; end if;
  insert into public.partner_commission_ledger(payment_order_id,partner_id,source,plan_key,eligible_amount,rate_bps,amount,currency,kind,
    reverses_id,reason,administrator_id,earned_at)
    values(credit.payment_order_id,credit.partner_id,credit.source,credit.plan_key,credit.eligible_amount,credit.rate_bps,-credit.amount,
      credit.currency,'reversal',credit.id,btrim(p_reason),auth.uid(),credit.earned_at)
    on conflict(reverses_id) do nothing returning id into reversal;
  if reversal is null then select id into reversal from public.partner_commission_ledger where reverses_id=credit.id; end if;
  return reversal;
end $$;
revoke all on function public.reverse_partner_commission(uuid,text) from public,anon,service_role;
grant execute on function public.reverse_partner_commission(uuid,text) to authenticated;

-- Aggregation returns no customer identities, invitation content or payment credentials.
create function public.read_partner_commissions(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rate integer; sales bigint; earned bigint; orders bigint; history jsonb;
begin
  if not(public.is_cardora_admin() or public.is_active_partner_owner(p_partner,auth.uid())) then
    raise exception 'Partner access denied' using errcode='42501'; end if;
  select coalesce(p.commission_rate_bps,s.default_rate_bps) into rate from public.partners p cross join public.partner_commission_settings s where p.id=p_partner;
  if not found then raise exception 'Partner not found' using errcode='P0002'; end if;
  select coalesce(sum(case when kind='credit' then eligible_amount else -eligible_amount end),0),
    coalesce(sum(amount),0),count(*) filter(where kind='credit')-count(*) filter(where kind='reversal')
    into sales,earned,orders from public.partner_commission_ledger where partner_id=p_partner;
  select coalesce(jsonb_agg(row_data order by created_at desc,id),'[]') into history from (
    select l.id,l.created_at,to_jsonb(l)-array['partner_id','administrator_id','reason','reverses_id'] ||
      jsonb_build_object('status',case when l.kind='reversal' or exists(select 1 from public.partner_commission_ledger r where r.reverses_id=l.id) then 'reversed' else 'earned' end) as row_data
      from public.partner_commission_ledger l where l.partner_id=p_partner
  ) history_rows;
  return jsonb_build_object('rateBps',rate,'eligibleSales',sales,'earnedCommissions',earned,'attributedOrders',orders,'entries',history);
end $$;
revoke all on function public.read_partner_commissions(uuid) from public,anon,service_role;
grant execute on function public.read_partner_commissions(uuid) to authenticated;
