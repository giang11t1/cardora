-- Additive foundation only: membership grants no access to customer-owned data.
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  studio_name text not null check (studio_name = btrim(studio_name) and char_length(studio_name) between 2 and 160),
  referral_code text not null unique default ('ST' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)))
    check (referral_code ~ '^[A-Z0-9]{6,24}$'),
  contact_name text not null check (contact_name = btrim(contact_name) and char_length(contact_name) between 2 and 120),
  contact_email text not null check (char_length(contact_email) <= 254 and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  contact_phone text not null check (contact_phone ~ '^[+0-9 ().-]{6,32}$' and contact_phone ~ '[0-9]'),
  website_url text check (website_url is null or (char_length(website_url) <= 2048 and website_url ~* '^https?://[^[:space:]]+$')),
  logo_url text check (logo_url is null or (char_length(logo_url) <= 2048 and logo_url ~* '^https://[^[:space:]]+$')),
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected', 'suspended')),
  created_by uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  terms_version text not null check (terms_version = 'foundation-v1'),
  terms_accepted_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  rejected_by uuid references auth.users(id) on delete restrict,
  rejected_at timestamptz,
  rejection_reason text check (rejection_reason is null or char_length(btrim(rejection_reason)) between 1 and 1000),
  suspended_by uuid references auth.users(id) on delete restrict,
  suspended_at timestamptz,
  suspension_reason text check (suspension_reason is null or char_length(btrim(suspension_reason)) between 1 and 1000),
  constraint partner_decision_metadata check (
    (status = 'pending' and approved_by is null and approved_at is null and rejected_by is null and rejected_at is null
      and rejection_reason is null and suspended_by is null and suspended_at is null and suspension_reason is null)
    or (status = 'active' and approved_by is not null and approved_at is not null and rejected_by is null and rejected_at is null
      and rejection_reason is null and suspended_by is null and suspended_at is null and suspension_reason is null)
    or (status = 'rejected' and approved_by is null and approved_at is null and rejected_by is not null and rejected_at is not null
      and rejection_reason is not null and suspended_by is null and suspended_at is null and suspension_reason is null)
    or (status = 'suspended' and approved_by is not null and approved_at is not null and rejected_by is null and rejected_at is null
      and rejection_reason is null and suspended_by is not null and suspended_at is not null and suspension_reason is not null)
  )
);
create index partners_status_created_idx on public.partners(status, created_at desc);

create table public.partner_members (
  partner_id uuid not null references public.partners(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'designer', 'sales')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (partner_id, user_id)
);
create unique index partner_one_owner_idx on public.partner_members(partner_id) where role = 'owner';
create index partner_members_user_idx on public.partner_members(user_id, partner_id);

create function public.partner_set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'partners' then
    if new.id is distinct from old.id or new.created_by is distinct from old.created_by
      or new.created_at is distinct from old.created_at or new.referral_code is distinct from old.referral_code
      or new.terms_version is distinct from old.terms_version or new.terms_accepted_at is distinct from old.terms_accepted_at
    then raise exception 'Partner identity is immutable' using errcode = '23514'; end if;
  else
    if new.partner_id is distinct from old.partner_id or new.user_id is distinct from old.user_id or new.created_at is distinct from old.created_at
    then raise exception 'Membership identity is immutable' using errcode = '23514'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.partner_set_updated_at() from public, anon, authenticated, service_role;
create trigger partners_updated before update on public.partners for each row execute function public.partner_set_updated_at();
create trigger partner_members_updated before update on public.partner_members for each row execute function public.partner_set_updated_at();

-- Deferred validation allows the organization and its owner to be inserted atomically.
create function public.partner_validate_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; founder uuid;
begin
  if tg_table_name = 'partners' then target := coalesce(new.id, old.id);
  else target := coalesce(new.partner_id, old.partner_id); end if;
  select created_by into founder from public.partners where id = target;
  if found and not exists (
    select 1 from public.partner_members where partner_id = target and user_id = founder and role = 'owner'
  ) then raise exception 'Partner must retain its founding owner' using errcode = '23514'; end if;
  return null;
end $$;
revoke all on function public.partner_validate_owner() from public, anon, authenticated, service_role;
create constraint trigger partners_owner after insert or update on public.partners
  deferrable initially deferred for each row execute function public.partner_validate_owner();
create constraint trigger partner_members_owner after insert or update or delete on public.partner_members
  deferrable initially deferred for each row execute function public.partner_validate_owner();

alter table public.partners enable row level security;
alter table public.partner_members enable row level security;
revoke all on public.partners, public.partner_members from public, anon, authenticated, service_role;
grant select on public.partners, public.partner_members to authenticated;

create function public.is_partner_member(p_partner_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partner_members where partner_id = p_partner_id and user_id = (select auth.uid()))
$$;
create function public.has_active_partner_membership(p_partner_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partner_members m join public.partners p on p.id = m.partner_id
    where m.partner_id = p_partner_id and m.user_id = (select auth.uid()) and p.status = 'active')
$$;
revoke all on function public.is_partner_member(uuid), public.has_active_partner_membership(uuid) from public, anon, service_role;
grant execute on function public.is_partner_member(uuid), public.has_active_partner_membership(uuid) to authenticated;

create policy "Members and Cardora admins can read partner applications" on public.partners
  for select to authenticated using (public.is_partner_member(id) or (select public.is_cardora_admin()));
create policy "Members can read their own membership" on public.partner_members
  for select to authenticated using (user_id = (select auth.uid()));
-- No client INSERT/UPDATE/DELETE policies or table privileges. Non-active members
-- can only read application status; active privileges must use the active helper.

create function public.register_partner(
  p_studio_name text, p_contact_name text, p_contact_email text, p_contact_phone text,
  p_website_url text, p_accept_terms boolean
)
returns public.partners language plpgsql security definer set search_path = '' as $$
declare applicant uuid := auth.uid(); result public.partners;
begin
  if applicant is null then raise exception 'Sign in to register' using errcode = '42501'; end if;
  if p_accept_terms is distinct from true then raise exception 'Accept partner terms' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(applicant::text, 26100000));
  select * into result from public.partners where created_by = applicant;
  if found then return result; end if;
  insert into public.partners(studio_name, contact_name, contact_email, contact_phone, website_url, created_by, terms_version)
    values(btrim(p_studio_name), btrim(p_contact_name), lower(btrim(p_contact_email)),
      btrim(p_contact_phone), nullif(btrim(p_website_url), ''), applicant, 'foundation-v1')
    returning * into result;
  insert into public.partner_members(partner_id, user_id, role) values(result.id, applicant, 'owner');
  return result;
end $$;
revoke all on function public.register_partner(text,text,text,text,text,boolean) from public, anon, service_role;
grant execute on function public.register_partner(text,text,text,text,text,boolean) to authenticated;

create function public.review_partner(p_partner_id uuid, p_action text, p_reason text default null)
returns public.partners language plpgsql security definer set search_path = '' as $$
declare result public.partners; target_status text; actor uuid := auth.uid();
begin
  if actor is null or not public.is_cardora_admin() then raise exception 'Cardora administrator required' using errcode = '42501'; end if;
  target_status := case p_action when 'approve' then 'active' when 'reject' then 'rejected' when 'suspend' then 'suspended' end;
  if target_status is null then raise exception 'Invalid review action' using errcode = '22023'; end if;
  if p_action in ('reject','suspend') and (p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000)
    then raise exception 'A decision reason is required' using errcode = '22023'; end if;
  select * into result from public.partners where id = p_partner_id for update;
  if not found then raise exception 'Partner not found' using errcode = 'P0002'; end if;
  if result.status = target_status then return result; end if;
  if not ((result.status = 'pending' and p_action in ('approve','reject')) or (result.status = 'active' and p_action = 'suspend'))
    then raise exception 'Partner status has changed; reload before reviewing' using errcode = '22023'; end if;
  update public.partners set status = target_status,
    approved_by = case when p_action = 'approve' then actor else approved_by end,
    approved_at = case when p_action = 'approve' then now() else approved_at end,
    rejected_by = case when p_action = 'reject' then actor else rejected_by end,
    rejected_at = case when p_action = 'reject' then now() else rejected_at end,
    rejection_reason = case when p_action = 'reject' then btrim(p_reason) else rejection_reason end,
    suspended_by = case when p_action = 'suspend' then actor else suspended_by end,
    suspended_at = case when p_action = 'suspend' then now() else suspended_at end,
    suspension_reason = case when p_action = 'suspend' then btrim(p_reason) else suspension_reason end
    where id = p_partner_id returning * into result;
  return result;
end $$;
revoke all on function public.review_partner(uuid,text,text) from public, anon, service_role;
grant execute on function public.review_partner(uuid,text,text) to authenticated;
