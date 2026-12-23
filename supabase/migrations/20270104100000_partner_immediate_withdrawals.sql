-- Preserve the original hold snapshots and record the policy release separately.
-- These locks make the policy cutover atomic with ledger and withdrawal writes.
lock table public.partner_commission_ledger, public.partner_withdrawals,
  public.partner_withdrawal_settings, public.partner_commission_holds in access exclusive mode;

create table public.partner_commission_hold_releases (
  credit_id uuid primary key references public.partner_commission_holds(credit_id) on delete restrict,
  released_at timestamptz not null default statement_timestamp(),
  reason text not null check (reason = 'immediate-withdrawals-policy-20270104')
);
alter table public.partner_commission_hold_releases enable row level security;
revoke all on public.partner_commission_hold_releases from public, anon, authenticated, service_role;
create trigger immutable_partner_hold_releases before update or delete on public.partner_commission_hold_releases
  for each row execute function public.immutable_partner_financial_record();

insert into public.partner_commission_hold_releases(credit_id, reason)
select l.id, 'immediate-withdrawals-policy-20270104'
from public.partner_commission_ledger l
join public.partner_commission_holds h on h.credit_id=l.id
where l.kind='credit' and h.available_at>statement_timestamp()
  and not exists(select 1 from public.partner_commission_ledger r where r.reverses_id=l.id);

-- Retain the former settings for audit without attributing this migration to an administrator.
create table public.partner_withdrawal_policy_changes (
  policy text primary key,
  previous_settings jsonb not null,
  applied_at timestamptz not null default statement_timestamp()
);
alter table public.partner_withdrawal_policy_changes enable row level security;
revoke all on public.partner_withdrawal_policy_changes from public, anon, authenticated, service_role;
create trigger immutable_partner_withdrawal_policy_changes before update or delete on public.partner_withdrawal_policy_changes
  for each row execute function public.immutable_partner_financial_record();
insert into public.partner_withdrawal_policy_changes(policy, previous_settings)
select 'immediate-withdrawals-policy-20270104', to_jsonb(s) from public.partner_withdrawal_settings s;

update public.partner_withdrawal_settings
  set minimum_amount=1, fee_amount=0, holding_days=0, updated_at=statement_timestamp(), updated_by=null;
alter table public.partner_withdrawal_settings
  alter column minimum_amount set default 1,
  alter column fee_amount set default 0,
  alter column holding_days set default 0,
  alter column payout_day drop default,
  add constraint partner_withdrawal_fixed_policy check (minimum_amount=1 and fee_amount=0 and holding_days=0);
revoke execute on function public.set_partner_withdrawal_settings(bigint,bigint,integer,integer) from authenticated;

create or replace function public.partner_withdrawal_balance(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare gross bigint; reversals bigint; net bigint; held bigint; reserved bigint; paid bigint;
begin
  select coalesce(sum(amount) filter(where kind='credit'),0),
    -coalesce(sum(amount) filter(where kind='reversal'),0),coalesce(sum(amount),0)
    into gross,reversals,net from public.partner_commission_ledger where partner_id=p_partner;
  select coalesce(sum(l.amount),0) into held from public.partner_commission_ledger l
    join public.partner_commission_holds h on h.credit_id=l.id
    where l.partner_id=p_partner and l.kind='credit' and h.available_at>statement_timestamp()
      and not exists(select 1 from public.partner_commission_ledger r where r.reverses_id=l.id)
      and not exists(select 1 from public.partner_commission_hold_releases x where x.credit_id=l.id);
  select coalesce(sum(requested_amount) filter(where status in ('pending','processing')),0),
    coalesce(sum(requested_amount) filter(where status='paid'),0) into reserved,paid
    from public.partner_withdrawals where partner_id=p_partner;
  return jsonb_build_object('grossEarned',gross,'reversed',reversals,'netEarned',net,'holding',held,
    'available',net-held-reserved-paid,'reserved',reserved,'paid',paid);
end $$;

create or replace function public.snapshot_partner_commission_hold()
returns trigger language plpgsql security definer set search_path='' as $$
declare flagged record;
begin
  if new.kind='credit' then
    insert into public.partner_commission_holds(credit_id,holding_days,available_at)
      values(new.id,0,least(new.earned_at,statement_timestamp()));
  else
    for flagged in update public.partner_withdrawals set reconciliation_required=true
      where partner_id=new.partner_id and status='processing' and not reconciliation_required returning id
    loop
      insert into public.partner_withdrawal_events(withdrawal_id,from_status,to_status,actor,reason)
        values(flagged.id,'processing','processing',new.administrator_id,'Commission reversal: manual reconciliation required');
    end loop;
  end if;
  return new;
end $$;

create or replace function public.partner_withdrawal_config()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('minimumAmount',minimum_amount,'feeAmount',fee_amount,'holdingDays',holding_days)
  from public.partner_withdrawal_settings
$$;
