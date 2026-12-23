create table public.partner_withdrawal_settings (
  singleton boolean primary key default true check(singleton),
  minimum_amount bigint not null default 200000 check(minimum_amount between 1 and 9007199254740991),
  fee_amount bigint not null default 0 check(fee_amount>=0 and fee_amount<minimum_amount),
  holding_days integer not null default 7 check(holding_days between 0 and 365),
  payout_day integer not null default 5 check(payout_day between 0 and 6),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete restrict
);
insert into public.partner_withdrawal_settings(singleton) values(true);
create table public.partner_bank_accounts (
  partner_id uuid primary key references public.partners(id) on delete restrict,
  bank_name text not null check(char_length(btrim(bank_name)) between 2 and 120 and bank_name !~ '[[:cntrl:]]' and bank_name !~ '^[0-9]+$'),
  account_number text not null check(account_number ~ '^[A-Za-z0-9]{6,34}$'),
  account_holder text not null check(char_length(btrim(account_holder)) between 2 and 120 and account_holder !~ '[[:cntrl:]]'),
  updated_at timestamptz not null default now()
);
-- Existing credits receive seven days from their original earned timestamp.
-- New credits snapshot the configured duration when recorded, including recovered credits.
create table public.partner_commission_holds (
  credit_id uuid primary key references public.partner_commission_ledger(id) on delete restrict,
  holding_days integer not null check(holding_days between 0 and 365),
  available_at timestamptz not null
);
create table public.partner_withdrawals (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete restrict,
  requested_amount bigint not null check(requested_amount between 1 and 9007199254740991),
  minimum_amount bigint not null check(minimum_amount between 1 and 9007199254740991),
  fee_amount bigint not null check(fee_amount>=0),
  net_amount bigint not null check(net_amount>0),
  currency text not null default 'VND' check(currency='VND'),
  bank_name text not null check(char_length(btrim(bank_name)) between 2 and 120 and bank_name !~ '[[:cntrl:]]' and bank_name !~ '^[0-9]+$'),
  account_number text not null check(account_number ~ '^[A-Za-z0-9]{6,34}$'),
  account_holder text not null check(char_length(btrim(account_holder)) between 2 and 120 and account_holder !~ '[[:cntrl:]]'),
  status text not null default 'pending' check(status in ('pending','processing','paid','rejected','cancelled')),
  created_at timestamptz not null default now(),
  processing_at timestamptz,
  completed_at timestamptz,
  processing_administrator uuid references auth.users(id) on delete restrict,
  transfer_reference text,
  reason text,
  reconciliation_required boolean not null default false,
  idempotency_key uuid not null,
  unique(partner_id,idempotency_key),
  check(requested_amount>=minimum_amount and net_amount=requested_amount-fee_amount),
  check((status='pending' and processing_at is null and completed_at is null and processing_administrator is null)
    or (status='processing' and processing_at is not null and processing_administrator is not null and completed_at is null)
    or (status='paid' and processing_at is not null and processing_administrator is not null and completed_at is not null)
    or (status in ('rejected','cancelled') and completed_at is not null)),
  check((status='paid' and transfer_reference is not null and transfer_reference ~ '^[A-Z0-9][A-Z0-9 ./_-]{4,127}$')
    or (status<>'paid' and transfer_reference is null)),
  check(status not in ('rejected','cancelled') or (reason is not null and char_length(btrim(reason)) between 1 and 1000))
);
create unique index partner_one_unresolved_withdrawal on public.partner_withdrawals(partner_id) where status in ('pending','processing');
create unique index partner_unique_transfer_reference on public.partner_withdrawals(transfer_reference) where transfer_reference is not null;
create index partner_withdrawal_history on public.partner_withdrawals(partner_id,created_at desc,id);
create index partner_withdrawal_admin_history on public.partner_withdrawals(status,created_at desc,id);
create table public.partner_withdrawal_events (
  id uuid primary key default gen_random_uuid(),
  withdrawal_id uuid not null references public.partner_withdrawals(id) on delete restrict,
  from_status text check(from_status in ('pending','processing','paid','rejected','cancelled')),
  to_status text not null check(to_status in ('pending','processing','paid','rejected','cancelled')),
  actor uuid not null references auth.users(id) on delete restrict,
  reason text,
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);
create index partner_withdrawal_events_history on public.partner_withdrawal_events(withdrawal_id,created_at,id);
create table public.partner_withdrawal_settings_audit (
  id uuid primary key default gen_random_uuid(),
  previous_settings jsonb not null,
  settings jsonb not null,
  administrator_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table public.partner_withdrawal_settings enable row level security;
alter table public.partner_bank_accounts enable row level security;
alter table public.partner_commission_holds enable row level security;
alter table public.partner_withdrawals enable row level security;
alter table public.partner_withdrawal_events enable row level security;
alter table public.partner_withdrawal_settings_audit enable row level security;
revoke all on public.partner_withdrawal_settings,public.partner_bank_accounts,public.partner_commission_holds,
  public.partner_withdrawals,public.partner_withdrawal_events,public.partner_withdrawal_settings_audit from public,anon,authenticated,service_role;
-- Bank details are available only via explicitly authorized financial operations.
create trigger immutable_partner_holds before update or delete on public.partner_commission_holds
  for each row execute function public.immutable_partner_financial_record();
create trigger immutable_partner_withdrawal_events before update or delete on public.partner_withdrawal_events
  for each row execute function public.immutable_partner_financial_record();
create trigger immutable_partner_withdrawal_settings_audit before update or delete on public.partner_withdrawal_settings_audit
  for each row execute function public.immutable_partner_financial_record();

create function public.lock_partner_finances(p_partner uuid)
returns void language sql set search_path='' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_partner::text,31100000))
$$;
revoke all on function public.lock_partner_finances(uuid) from public,anon,authenticated,service_role;
create function public.lock_partner_ledger_insert()
returns trigger language plpgsql security definer set search_path='' as $$
begin perform public.lock_partner_finances(new.partner_id); return new; end $$;
revoke all on function public.lock_partner_ledger_insert() from public,anon,authenticated,service_role;
create trigger lock_partner_ledger_insert before insert on public.partner_commission_ledger
  for each row execute function public.lock_partner_ledger_insert();

create function public.partner_withdrawal_balance(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare gross bigint; reversals bigint; net bigint; held bigint; reserved bigint; paid bigint;
begin
  select coalesce(sum(amount) filter(where kind='credit'),0),
    -coalesce(sum(amount) filter(where kind='reversal'),0),coalesce(sum(amount),0)
    into gross,reversals,net from public.partner_commission_ledger where partner_id=p_partner;
  select coalesce(sum(l.amount),0) into held from public.partner_commission_ledger l
    join public.partner_commission_holds h on h.credit_id=l.id
    where l.partner_id=p_partner and l.kind='credit' and h.available_at>statement_timestamp()
      and not exists(select 1 from public.partner_commission_ledger r where r.reverses_id=l.id);
  select coalesce(sum(requested_amount) filter(where status in ('pending','processing')),0),
    coalesce(sum(requested_amount) filter(where status='paid'),0) into reserved,paid
    from public.partner_withdrawals where partner_id=p_partner;
  return jsonb_build_object('grossEarned',gross,'reversed',reversals,'netEarned',net,'holding',held,
    'available',net-held-reserved-paid,'reserved',reserved,'paid',paid);
end $$;
revoke all on function public.partner_withdrawal_balance(uuid) from public,anon,authenticated,service_role;
create function public.snapshot_partner_commission_hold()
returns trigger language plpgsql security definer set search_path='' as $$
declare days integer; flagged record;
begin
  if new.kind='credit' then
    select holding_days into days from public.partner_withdrawal_settings for share;
    insert into public.partner_commission_holds(credit_id,holding_days,available_at)
      values(new.id,days,new.earned_at+days*interval '24 hours');
  else
    -- An external transfer might already be underway; never release its reservation here.
    for flagged in update public.partner_withdrawals set reconciliation_required=true
      where partner_id=new.partner_id and status='processing' and not reconciliation_required returning id
    loop
      insert into public.partner_withdrawal_events(withdrawal_id,from_status,to_status,actor,reason)
        values(flagged.id,'processing','processing',new.administrator_id,'Commission reversal: manual reconciliation required');
    end loop;
  end if;
  return new;
end $$;
revoke all on function public.snapshot_partner_commission_hold() from public,anon,authenticated,service_role;
create trigger snapshot_partner_commission_hold after insert on public.partner_commission_ledger
  for each row execute function public.snapshot_partner_commission_hold();
insert into public.partner_commission_holds(credit_id,holding_days,available_at)
  select id,7,earned_at+7*interval '24 hours' from public.partner_commission_ledger where kind='credit'
  on conflict(credit_id) do nothing;
create function public.guard_partner_withdrawal()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'Withdrawal records cannot be deleted' using errcode='42501'; end if;
  if old.status in ('paid','rejected','cancelled') then raise exception 'Completed withdrawals are immutable' using errcode='42501'; end if;
  if row(new.id,new.partner_id,new.requested_amount,new.minimum_amount,new.fee_amount,new.net_amount,new.currency,
    new.bank_name,new.account_number,new.account_holder,new.created_at,new.idempotency_key)
    is distinct from row(old.id,old.partner_id,old.requested_amount,old.minimum_amount,old.fee_amount,old.net_amount,old.currency,
    old.bank_name,old.account_number,old.account_holder,old.created_at,old.idempotency_key) then
    raise exception 'Withdrawal snapshot is immutable' using errcode='42501'; end if;
  if not((old.status='pending' and new.status in ('pending','processing','rejected','cancelled'))
    or (old.status='processing' and new.status in ('processing','paid','rejected'))) then
    raise exception 'Invalid withdrawal transition' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function public.guard_partner_withdrawal() from public,anon,authenticated,service_role;
create trigger guard_partner_withdrawal before update or delete on public.partner_withdrawals
  for each row execute function public.guard_partner_withdrawal();

create function public.save_partner_bank_account(p_partner uuid,p_bank_name text,p_account_number text,p_account_holder text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.lock_partner_finances(p_partner);
  perform 1 from public.partners where id=p_partner for share;
  if not public.is_active_partner_owner(p_partner,auth.uid()) then raise exception 'Active founding owner required' using errcode='42501'; end if;
  if p_bank_name is null or char_length(btrim(p_bank_name)) not between 2 and 120 or p_bank_name ~ '[[:cntrl:]]'
    or btrim(p_bank_name) ~ '^[0-9]+$'
    or p_account_number is null or btrim(p_account_number) !~ '^[A-Za-z0-9]{6,34}$'
    or p_account_holder is null or char_length(btrim(p_account_holder)) not between 2 and 120 or p_account_holder ~ '[[:cntrl:]]' then
    raise exception 'Invalid receiving bank account' using errcode='22023'; end if;
  insert into public.partner_bank_accounts(partner_id,bank_name,account_number,account_holder)
    values(p_partner,btrim(p_bank_name),btrim(p_account_number),btrim(p_account_holder))
    on conflict(partner_id) do update set bank_name=excluded.bank_name,account_number=excluded.account_number,
      account_holder=excluded.account_holder,updated_at=clock_timestamp();
end $$;
revoke all on function public.save_partner_bank_account(uuid,text,text,text) from public,anon,service_role;
grant execute on function public.save_partner_bank_account(uuid,text,text,text) to authenticated;

create function public.create_partner_withdrawal(p_partner uuid,p_amount bigint,p_key uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare existing public.partner_withdrawals; config public.partner_withdrawal_settings; bank public.partner_bank_accounts; result uuid; balance jsonb;
begin
  perform public.lock_partner_finances(p_partner);
  perform 1 from public.partners where id=p_partner for share;
  if not public.is_active_partner_owner(p_partner,auth.uid()) then raise exception 'Active founding owner required' using errcode='42501'; end if;
  if p_key is null or p_amount is null or p_amount not between 1 and 9007199254740991 then
    raise exception 'Invalid withdrawal request' using errcode='22023'; end if;
  select * into existing from public.partner_withdrawals where partner_id=p_partner and idempotency_key=p_key;
  if found then
    if existing.requested_amount<>p_amount then raise exception 'Idempotency key conflicts with original amount' using errcode='23505'; end if;
    return existing.id;
  end if;
  select * into config from public.partner_withdrawal_settings for share;
  if p_amount<config.minimum_amount then raise exception 'Amount below withdrawal minimum' using errcode='22023'; end if;
  select * into bank from public.partner_bank_accounts where partner_id=p_partner;
  if not found then raise exception 'Receiving bank account required' using errcode='22023'; end if;
  if exists(select 1 from public.partner_withdrawals where partner_id=p_partner and status in ('pending','processing')) then
    raise exception 'Unresolved withdrawal already exists' using errcode='23505'; end if;
  balance:=public.partner_withdrawal_balance(p_partner);
  if p_amount>(balance->>'available')::bigint then raise exception 'Insufficient available commissions' using errcode='22023'; end if;
  insert into public.partner_withdrawals(partner_id,requested_amount,minimum_amount,fee_amount,net_amount,bank_name,account_number,account_holder,idempotency_key)
    values(p_partner,p_amount,config.minimum_amount,config.fee_amount,p_amount-config.fee_amount,bank.bank_name,bank.account_number,bank.account_holder,p_key)
    returning id into result;
  insert into public.partner_withdrawal_events(withdrawal_id,to_status,actor) values(result,'pending',auth.uid());
  return result;
end $$;
revoke all on function public.create_partner_withdrawal(uuid,bigint,uuid) from public,anon,service_role;
grant execute on function public.create_partner_withdrawal(uuid,bigint,uuid) to authenticated;

create function public.cancel_partner_withdrawal(p_request uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare request public.partner_withdrawals;
begin
  select * into request from public.partner_withdrawals where id=p_request;
  if not found then raise exception 'Withdrawal not found' using errcode='P0002'; end if;
  perform public.lock_partner_finances(request.partner_id);
  perform 1 from public.partners where id=request.partner_id for share;
  if not public.is_active_partner_owner(request.partner_id,auth.uid()) then raise exception 'Active founding owner required' using errcode='42501'; end if;
  select * into request from public.partner_withdrawals where id=p_request for update;
  if request.status='cancelled' then return request.id; end if;
  if request.status<>'pending' then raise exception 'Only pending withdrawals can be cancelled' using errcode='23514'; end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000 then raise exception 'Cancellation reason required' using errcode='22023'; end if;
  update public.partner_withdrawals set status='cancelled',completed_at=clock_timestamp(),reason=btrim(p_reason) where id=p_request;
  insert into public.partner_withdrawal_events(withdrawal_id,from_status,to_status,actor,reason)
    values(p_request,'pending','cancelled',auth.uid(),btrim(p_reason));
  return p_request;
end $$;
revoke all on function public.cancel_partner_withdrawal(uuid,text) from public,anon,service_role;
grant execute on function public.cancel_partner_withdrawal(uuid,text) to authenticated;

create function public.admin_transition_partner_withdrawal(p_request uuid,p_action text,p_reason text default null,
  p_reference text default null,p_acknowledge boolean default false,p_no_transfer boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare request public.partner_withdrawals; partner_status text; balance jsonb; risk boolean; reference text; next_status text;
begin
  if not public.is_cardora_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_reason is not null and char_length(btrim(p_reason))>1000 then raise exception 'Invalid reason' using errcode='22023'; end if;
  select * into request from public.partner_withdrawals where id=p_request;
  if not found then raise exception 'Withdrawal not found' using errcode='P0002'; end if;
  perform public.lock_partner_finances(request.partner_id);
  select status into partner_status from public.partners where id=request.partner_id for share;
  select * into request from public.partner_withdrawals where id=p_request for update;
  reference:=upper(btrim(p_reference));
  if p_action='paid' and request.status='paid' and request.transfer_reference=reference then return p_request; end if;
  if p_action='process' and request.status='processing' then return p_request; end if;
  if p_action='reject' and request.status='rejected' then return p_request; end if;
  balance:=public.partner_withdrawal_balance(request.partner_id);
  risk:=request.reconciliation_required or partner_status<>'active' or (balance->>'available')::bigint<0;
  if p_action='process' then
    if request.status<>'pending' then raise exception 'Only pending withdrawals can enter processing' using errcode='23514'; end if;
    if risk then raise exception 'Partner inactive or withdrawal backing insufficient' using errcode='22023'; end if;
    next_status:='processing';
    update public.partner_withdrawals set status=next_status,processing_at=clock_timestamp(),processing_administrator=auth.uid() where id=p_request;
  elsif p_action='reject' then
    if request.status not in ('pending','processing') then raise exception 'Withdrawal cannot be rejected' using errcode='23514'; end if;
    if request.status='processing' and not coalesce(p_no_transfer,false) then raise exception 'Confirm that no external transfer occurred' using errcode='22023'; end if;
    if p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000 then raise exception 'Rejection reason required' using errcode='22023'; end if;
    next_status:='rejected';
    update public.partner_withdrawals set status=next_status,completed_at=clock_timestamp(),reason=btrim(p_reason) where id=p_request;
  elsif p_action='paid' then
    if request.status<>'processing' then raise exception 'Only processing withdrawals can be paid' using errcode='23514'; end if;
    if reference is null or reference !~ '^[A-Z0-9][A-Z0-9 ./_-]{4,127}$' then raise exception 'Valid bank transfer reference required' using errcode='22023'; end if;
    if risk and (not coalesce(p_acknowledge,false) or p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000) then
      raise exception 'Explicit reconciliation acknowledgement and reason required' using errcode='22023'; end if;
    next_status:='paid';
    update public.partner_withdrawals set status=next_status,completed_at=clock_timestamp(),transfer_reference=reference,
      reconciliation_required=risk,reason=nullif(btrim(p_reason),'') where id=p_request;
  else raise exception 'Invalid withdrawal action' using errcode='22023'; end if;
  insert into public.partner_withdrawal_events(withdrawal_id,from_status,to_status,actor,reason,acknowledged)
    values(p_request,request.status,next_status,auth.uid(),nullif(btrim(p_reason),''),
      (p_action='paid' and coalesce(p_acknowledge,false)) or (p_action='reject' and coalesce(p_no_transfer,false)));
  return p_request;
end $$;
revoke all on function public.admin_transition_partner_withdrawal(uuid,text,text,text,boolean,boolean) from public,anon,service_role;
grant execute on function public.admin_transition_partner_withdrawal(uuid,text,text,text,boolean,boolean) to authenticated;

create function public.set_partner_withdrawal_settings(p_minimum bigint,p_fee bigint,p_holding integer,p_day integer default 5)
returns void language plpgsql security definer set search_path='' as $$
declare previous public.partner_withdrawal_settings;
begin
  if not public.is_cardora_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_minimum is null or p_minimum not between 1 and 9007199254740991 or p_fee is null or p_fee<0 or p_fee>=p_minimum
    or p_holding is null or p_holding not between 0 and 365 or p_day is null or p_day not between 0 and 6 then
    raise exception 'Invalid withdrawal settings' using errcode='22023'; end if;
  select * into previous from public.partner_withdrawal_settings for update;
  update public.partner_withdrawal_settings set minimum_amount=p_minimum,fee_amount=p_fee,holding_days=p_holding,
    payout_day=p_day,updated_at=clock_timestamp(),updated_by=auth.uid();
  insert into public.partner_withdrawal_settings_audit(previous_settings,settings,administrator_id)
    values(to_jsonb(previous),jsonb_build_object('minimumAmount',p_minimum,'feeAmount',p_fee,'holdingDays',p_holding,'payoutDay',p_day),auth.uid());
end $$;
revoke all on function public.set_partner_withdrawal_settings(bigint,bigint,integer,integer) from public,anon,service_role;
grant execute on function public.set_partner_withdrawal_settings(bigint,bigint,integer,integer) to authenticated;

create function public.partner_withdrawal_config()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('minimumAmount',minimum_amount,'feeAmount',fee_amount,'holdingDays',holding_days,
    'schedule',(array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[payout_day+1])
  from public.partner_withdrawal_settings
$$;
revoke all on function public.partner_withdrawal_config() from public,anon,authenticated,service_role;
create function public.partner_withdrawal_request_json(p_request public.partner_withdrawals)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',p_request.id,'partnerId',p_request.partner_id,
    'partnerName',(select studio_name from public.partners where id=p_request.partner_id),
    'requestedAmount',p_request.requested_amount,'feeAmount',p_request.fee_amount,'netAmount',p_request.net_amount,'currency','VND',
    'bank',jsonb_build_object('bankName',p_request.bank_name,'accountNumber',p_request.account_number,'accountHolder',p_request.account_holder),
    'status',p_request.status,'createdAt',p_request.created_at,'processingAt',p_request.processing_at,'completedAt',p_request.completed_at,
    'processingAdmin',p_request.processing_administrator,'transferReference',p_request.transfer_reference,'reason',p_request.reason,
    'reconciliationRequired',p_request.reconciliation_required or (p_request.status='processing' and (
      (select status from public.partners where id=p_request.partner_id)<>'active' or
      (public.partner_withdrawal_balance(p_request.partner_id)->>'available')::bigint<0)),
    'history',(select coalesce(jsonb_agg(jsonb_build_object('from',from_status,'to',to_status,'at',created_at,
      'actor',actor,'reason',reason,'acknowledged',acknowledged) order by created_at,id),'[]') from public.partner_withdrawal_events where withdrawal_id=p_request.id))
$$;
revoke all on function public.partner_withdrawal_request_json(public.partner_withdrawals) from public,anon,authenticated,service_role;
create function public.read_partner_withdrawals(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare bank jsonb; requests jsonb;
begin
  if not(public.is_cardora_admin() or public.is_active_partner_owner(p_partner,auth.uid())) then raise exception 'Partner access denied' using errcode='42501'; end if;
  select jsonb_build_object('bankName',bank_name,'accountNumber',account_number,'accountHolder',account_holder,'updatedAt',updated_at)
    into bank from public.partner_bank_accounts where partner_id=p_partner;
  select coalesce(jsonb_agg(public.partner_withdrawal_request_json(w) order by created_at desc,id),'[]') into requests
    from public.partner_withdrawals w where partner_id=p_partner;
  return jsonb_build_object('config',public.partner_withdrawal_config(),'balance',public.partner_withdrawal_balance(p_partner),'bank',bank,'requests',requests);
end $$;
revoke all on function public.read_partner_withdrawals(uuid) from public,anon,service_role;
grant execute on function public.read_partner_withdrawals(uuid) to authenticated;
create function public.read_admin_partner_withdrawals()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare requests jsonb; balances jsonb;
begin
  if not public.is_cardora_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  select coalesce(jsonb_agg(public.partner_withdrawal_request_json(w) order by created_at desc,id),'[]') into requests from public.partner_withdrawals w;
  select coalesce(jsonb_object_agg(p.id,public.partner_withdrawal_balance(p.id)),'{}') into balances from public.partners p;
  return jsonb_build_object('config',public.partner_withdrawal_config(),'requests',requests,'balances',balances);
end $$;
revoke all on function public.read_admin_partner_withdrawals() from public,anon,service_role;
grant execute on function public.read_admin_partner_withdrawals() to authenticated;
