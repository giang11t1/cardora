-- Existing customers are wedding customers. Reunion customers have an
-- organizer instead of a bride and groom; neither type may impersonate the
-- other when creating an invitation.
alter table public.partner_customers
  add column customer_type text not null default 'wedding',
  add column organizer_name text,
  alter column bride_name drop not null,
  alter column groom_name drop not null;

alter table public.partner_customers
  add constraint partner_customers_type_identity_check check (
    (customer_type = 'wedding' and bride_name is not null and groom_name is not null
      and organizer_name is null)
    or
    (customer_type = 'reunion' and bride_name is null and groom_name is null
      and wedding_date is null and organizer_name is not null
      and char_length(btrim(organizer_name)) between 1 and 150)
  );

create function public.save_reunion_partner_customer(
  p_partner_id uuid, p_customer_id uuid, p_organizer text, p_phone text,
  p_email text, p_notes text, p_archived boolean, p_create boolean
) returns public.partner_customers
language plpgsql security definer set search_path = '' as $$
declare result public.partner_customers;
begin
  perform 1 from public.partners where id = p_partner_id for share;
  if not public.is_active_partner_owner(p_partner_id, auth.uid()) then
    raise exception 'Active founding owner required' using errcode = '42501';
  end if;
  if p_create then
    insert into public.partner_customers(
      id, partner_id, customer_type, organizer_name, phone, email, notes
    ) values (
      p_customer_id, p_partner_id, 'reunion', btrim(p_organizer),
      nullif(btrim(p_phone), ''), nullif(lower(btrim(p_email)), ''), p_notes
    ) on conflict (id) do nothing;
    select * into result from public.partner_customers
      where id = p_customer_id and partner_id = p_partner_id and customer_type = 'reunion';
  else
    update public.partner_customers set organizer_name = btrim(p_organizer),
      phone = nullif(btrim(p_phone), ''), email = nullif(lower(btrim(p_email)), ''),
      notes = p_notes, archived = p_archived, updated_at = clock_timestamp()
    where id = p_customer_id and partner_id = p_partner_id and customer_type = 'reunion'
    returning * into result;
  end if;
  if result.id is null then raise exception 'Customer not found' using errcode = 'P0002'; end if;
  return result;
end $$;
revoke all on function public.save_reunion_partner_customer(uuid,uuid,text,text,text,text,boolean,boolean) from public,anon,service_role;
grant execute on function public.save_reunion_partner_customer(uuid,uuid,text,text,text,text,boolean,boolean) to authenticated;

create or replace function public.create_partner_invitation(
  p_partner_id uuid, p_customer_id uuid, p_invitation_id uuid,
  p_template text, p_content jsonb, p_theme jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare customer public.partner_customers; existing public.partner_invitations; invitation_title text;
begin
  perform 1 from public.partners where id = p_partner_id for share;
  if not public.is_active_partner_owner(p_partner_id, auth.uid()) then
    raise exception 'Active founding owner required' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_invitation_id::text, 29100000));
  select * into existing from public.partner_invitations where invitation_id = p_invitation_id;
  if found then
    if existing.partner_id = p_partner_id and existing.customer_id = p_customer_id then return p_invitation_id; end if;
    raise exception 'Invitation identity conflict' using errcode = '23505';
  end if;
  select * into customer from public.partner_customers
    where id = p_customer_id and partner_id = p_partner_id for share;
  if not found or customer.archived then raise exception 'Active customer required' using errcode = 'P0002'; end if;
  if coalesce(char_length(p_template), 0) not between 1 and 100
    or jsonb_typeof(p_content) is distinct from 'object'
    or jsonb_typeof(p_theme) is distinct from 'object'
    or p_content->>'version' is distinct from '1'
    then raise exception 'Invalid invitation' using errcode = '22023'; end if;

  if customer.customer_type = 'reunion' then
    if p_template <> 'the-reunion' or jsonb_typeof(p_content->'reunion') is distinct from 'object'
      or p_content#>>'{reunion,version}' is distinct from '1'
      or p_content ? 'wedding' or p_content ? 'draft'
      then raise exception 'Invalid reunion invitation' using errcode = '22023'; end if;
    p_content := jsonb_set(p_content, '{reunion,organizerName}', to_jsonb(customer.organizer_name));
    invitation_title := customer.organizer_name;
  else
    if p_template = 'the-reunion'
      or p_content#>>'{wedding,id}' is distinct from p_invitation_id::text
      or jsonb_typeof(p_content->'draft') is distinct from 'object'
      or jsonb_typeof(p_content#>'{wedding,couple,bride}') is distinct from 'object'
      or jsonb_typeof(p_content#>'{wedding,couple,groom}') is distinct from 'object'
      or (customer.wedding_date is not null and p_content#>>'{draft,date}' is distinct from customer.wedding_date::text)
      then raise exception 'Invalid invitation' using errcode = '22023'; end if;
    p_content := jsonb_set(p_content, '{draft,brideName}', to_jsonb(customer.bride_name));
    p_content := jsonb_set(p_content, '{draft,groomName}', to_jsonb(customer.groom_name));
    p_content := jsonb_set(p_content, '{wedding,couple,bride,name}', to_jsonb(customer.bride_name));
    p_content := jsonb_set(p_content, '{wedding,couple,bride,fullName}', to_jsonb(customer.bride_name));
    p_content := jsonb_set(p_content, '{wedding,couple,groom,name}', to_jsonb(customer.groom_name));
    p_content := jsonb_set(p_content, '{wedding,couple,groom,fullName}', to_jsonb(customer.groom_name));
    invitation_title := customer.bride_name || ' & ' || customer.groom_name;
  end if;
  insert into public.invitations(id, owner_id, template_id, title, content, theme_configuration, explicitly_saved)
    values(p_invitation_id, auth.uid(), p_template, left(invitation_title, 200), p_content, p_theme, false);
  insert into public.partner_invitations(invitation_id, partner_id, customer_id)
    values(p_invitation_id, p_partner_id, p_customer_id);
  return p_invitation_id;
end $$;
