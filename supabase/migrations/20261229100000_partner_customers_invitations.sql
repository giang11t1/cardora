create table public.partner_customers (
  id uuid primary key,
  partner_id uuid not null references public.partners(id) on delete cascade,
  bride_name text not null check (char_length(btrim(bride_name)) between 1 and 100),
  groom_name text not null check (char_length(btrim(groom_name)) between 1 and 100),
  phone text check (phone is null or phone ~ '^[+0-9 ().-]{6,32}$'),
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  wedding_date date,
  notes text not null default '' check (char_length(notes) <= 2000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (partner_id, id)
);
create index partner_customers_list_idx on public.partner_customers(partner_id, archived, created_at desc);
create table public.partner_invitations (
  invitation_id uuid primary key references public.invitations(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete restrict,
  customer_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (partner_id, customer_id) references public.partner_customers(partner_id, id) on delete restrict
);
create index partner_invitations_customer_idx on public.partner_invitations(partner_id, customer_id);
create function public.validate_partner_invitation_link()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then raise exception 'Business invitation relationship is immutable' using errcode='23514'; end if;
  if not exists(select 1 from public.invitations i join public.partners p on p.created_by=i.owner_id
    where i.id=new.invitation_id and p.id=new.partner_id) then
    raise exception 'Business invitation owner mismatch' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function public.validate_partner_invitation_link() from public,anon,authenticated,service_role;
create trigger partner_link_identity before insert or update on public.partner_invitations
  for each row execute function public.validate_partner_invitation_link();

create function public.is_active_partner_owner(p_partner_id uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.partners p join public.partner_members m on m.partner_id=p.id
    where p.id=p_partner_id and p.created_by=p_owner and p.status='active' and m.user_id=p_owner and m.role='owner')
$$;
revoke all on function public.is_active_partner_owner(uuid,uuid) from public,anon;
grant execute on function public.is_active_partner_owner(uuid,uuid) to authenticated,service_role;

-- Explicit links are private and immutable; personal invitations have no link.
create function public.partner_invitation_allowed(p_invitation uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists(select 1 from public.partner_invitations where invitation_id=p_invitation)
    or exists(select 1 from public.partner_invitations l where l.invitation_id=p_invitation
      and public.is_active_partner_owner(l.partner_id,p_owner))
$$;
revoke all on function public.partner_invitation_allowed(uuid,uuid) from public,anon;
grant execute on function public.partner_invitation_allowed(uuid,uuid) to authenticated,service_role;
alter table public.partner_customers enable row level security;
alter table public.partner_invitations enable row level security;
revoke all on public.partner_customers,public.partner_invitations from public,anon,authenticated,service_role;
grant select on public.partner_customers,public.partner_invitations to authenticated;
create policy "Active founding owners read customers" on public.partner_customers for select to authenticated
  using(public.is_active_partner_owner(partner_id,(select auth.uid())));
create policy "Active founding owners read business links" on public.partner_invitations for select to authenticated
  using(public.is_active_partner_owner(partner_id,(select auth.uid())));
create policy "Partner invitation access restriction" on public.invitations as restrictive for all to authenticated
  using(public.partner_invitation_allowed(id,(select auth.uid())))
  with check(public.partner_invitation_allowed(id,(select auth.uid())));
create policy "Partner publication access restriction" on public.invitation_publications as restrictive for select to authenticated
  using(public.partner_invitation_allowed(invitation_id,(select auth.uid())));
create policy "Partner payment access restriction" on public.payment_orders as restrictive for select to authenticated
  using(public.partner_invitation_allowed(invitation_id,(select auth.uid())));
create policy "Partner preparation access restriction" on public.payment_preparations as restrictive for select to authenticated
  using(public.partner_invitation_allowed(invitation_id,(select auth.uid())));
create policy "Partner pending publication restriction" on public.pending_publication_operations as restrictive for select to authenticated
  using(public.partner_invitation_allowed(invitation_id,(select auth.uid())));
create policy "Partner asset access restriction" on storage.objects as restrictive for all to authenticated
  using(bucket_id <> 'invitation-assets' or case when (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then public.partner_invitation_allowed(((storage.foldername(name))[2])::uuid,(select auth.uid())) else true end)
  with check(bucket_id <> 'invitation-assets' or case when (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then public.partner_invitation_allowed(((storage.foldername(name))[2])::uuid,(select auth.uid())) else true end);

create function public.save_partner_customer(p_partner_id uuid,p_customer_id uuid,p_bride text,p_groom text,
  p_phone text,p_email text,p_date date,p_notes text,p_archived boolean,p_create boolean)
returns public.partner_customers language plpgsql security definer set search_path = '' as $$
declare result public.partner_customers;
begin
  perform 1 from public.partners where id=p_partner_id for share;
  if not public.is_active_partner_owner(p_partner_id,auth.uid()) then
    raise exception 'Active founding owner required' using errcode='42501'; end if;
  if p_create then
    insert into public.partner_customers(id,partner_id,bride_name,groom_name,phone,email,wedding_date,notes)
      values(p_customer_id,p_partner_id,btrim(p_bride),btrim(p_groom),nullif(btrim(p_phone),''),nullif(lower(btrim(p_email)),''),p_date,p_notes)
      on conflict(id) do nothing;
    select * into result from public.partner_customers where id=p_customer_id and partner_id=p_partner_id;
  else
    update public.partner_customers set bride_name=btrim(p_bride),groom_name=btrim(p_groom),phone=nullif(btrim(p_phone),''),
      email=nullif(lower(btrim(p_email)),''),wedding_date=p_date,notes=p_notes,archived=p_archived,updated_at=clock_timestamp()
      where id=p_customer_id and partner_id=p_partner_id returning * into result;
  end if;
  if result.id is null then raise exception 'Customer not found' using errcode='P0002'; end if;
  return result;
end $$;
revoke all on function public.save_partner_customer(uuid,uuid,text,text,text,text,date,text,boolean,boolean) from public,anon,service_role;
grant execute on function public.save_partner_customer(uuid,uuid,text,text,text,text,date,text,boolean,boolean) to authenticated;

create function public.create_partner_invitation(p_partner_id uuid,p_customer_id uuid,p_invitation_id uuid,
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
  insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
    values(p_invitation_id,auth.uid(),p_template,left(customer.bride_name || ' & ' || customer.groom_name,200),p_content,p_theme);
  insert into public.partner_invitations(invitation_id,partner_id,customer_id)
    values(p_invitation_id,p_partner_id,p_customer_id);
  return p_invitation_id;
end $$;
revoke all on function public.create_partner_invitation(uuid,uuid,uuid,text,jsonb,jsonb) from public,anon,service_role;
grant execute on function public.create_partner_invitation(uuid,uuid,uuid,text,jsonb,jsonb) to authenticated;

-- Even service-role checkout creation must respect suspension. Paid webhook
-- updates/fulfillment remain untouched: this only guards new operations.
create function public.guard_partner_checkout_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor uuid;
begin
  if tg_table_name in ('payment_orders','payment_preparations') then actor := new.user_id;
  else actor := new.owner_id; end if;
  perform 1 from public.partners p join public.partner_invitations l on l.partner_id=p.id
    where l.invitation_id=new.invitation_id for share of p;
  if not public.partner_invitation_allowed(new.invitation_id,actor) then
    raise exception 'Partner invitation is restricted' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function public.guard_partner_checkout_insert() from public,anon,authenticated,service_role;
create trigger partner_payment_insert before insert on public.payment_orders for each row execute function public.guard_partner_checkout_insert();
create trigger partner_preparation_insert before insert on public.payment_preparations for each row execute function public.guard_partner_checkout_insert();
create trigger partner_operation_insert before insert on public.pending_publication_operations for each row execute function public.guard_partner_checkout_insert();

-- Serialize owner-initiated publication updates with suspension, without
-- guarding the separate verified-payment fulfillment functions.
create function public.guard_partner_invitation_operation(p_invitation uuid,p_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.partners p join public.partner_invitations l on l.partner_id=p.id
    where l.invitation_id=p_invitation for share of p;
  if not public.partner_invitation_allowed(p_invitation,p_owner) then
    raise exception 'Partner invitation is restricted' using errcode='42501'; end if;
end $$;
revoke all on function public.guard_partner_invitation_operation(uuid,uuid) from public,anon,authenticated,service_role;
alter function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  rename to republish_wedding_invitation_before_partner_guard;
revoke all on function public.republish_wedding_invitation_before_partner_guard(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  from public,anon,authenticated,service_role;
create function public.republish_wedding_invitation(
  target_id uuid,target_owner uuid,candidate text,snapshot jsonb,asset_paths text[],
  expected_updated_at timestamptz,expected_draft_revision timestamptz,expected_plan text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.guard_partner_invitation_operation(target_id,target_owner);
  return public.republish_wedding_invitation_before_partner_guard(target_id,target_owner,candidate,snapshot,asset_paths,
    expected_updated_at,expected_draft_revision,expected_plan);
end $$;
revoke all on function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text) to service_role;
alter function public.update_invitation_publication_snapshot(uuid,uuid,uuid,timestamptz,jsonb,text)
  rename to update_invitation_publication_snapshot_before_partner_guard;
revoke all on function public.update_invitation_publication_snapshot_before_partner_guard(uuid,uuid,uuid,timestamptz,jsonb,text)
  from public,anon,authenticated,service_role;
create function public.update_invitation_publication_snapshot(
  p_publication_id uuid,p_invitation_id uuid,p_owner_id uuid,p_expected_updated_at timestamptz,p_snapshot jsonb,p_required_plan text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.guard_partner_invitation_operation(p_invitation_id,p_owner_id);
  return public.update_invitation_publication_snapshot_before_partner_guard(
    p_publication_id,p_invitation_id,p_owner_id,p_expected_updated_at,p_snapshot,p_required_plan);
end $$;
revoke all on function public.update_invitation_publication_snapshot(uuid,uuid,uuid,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.update_invitation_publication_snapshot(uuid,uuid,uuid,timestamptz,jsonb,text) to service_role;
alter function public.unpublish_wedding_invitation(uuid) rename to unpublish_wedding_invitation_before_partner_guard;
revoke all on function public.unpublish_wedding_invitation_before_partner_guard(uuid) from public,anon,authenticated,service_role;
create function public.unpublish_wedding_invitation(target_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform public.guard_partner_invitation_operation(target_id,auth.uid());
  return public.unpublish_wedding_invitation_before_partner_guard(target_id);
end $$;
revoke all on function public.unpublish_wedding_invitation(uuid) from public,anon,service_role;
grant execute on function public.unpublish_wedding_invitation(uuid) to authenticated;
