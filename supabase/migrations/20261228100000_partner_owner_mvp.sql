-- Preserve all organizations, memberships and role definitions; narrow MVP writes.
create or replace function public.update_partner_settings(
  p_partner_id uuid, p_studio_name text, p_contact_name text,
  p_contact_email text, p_contact_phone text, p_website_url text
)
returns public.partners language plpgsql security definer set search_path = '' as $$
declare result public.partners; member_role text; actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into result from public.partners where id = p_partner_id for update;
  select role into member_role from public.partner_members
    where partner_id = p_partner_id and user_id = actor for share;
  if member_role is distinct from 'owner' or result.created_by is distinct from actor then
    raise exception 'Founding owner membership required' using errcode = '42501';
  end if;
  if result.status is distinct from 'active' then
    raise exception 'Active partner required' using errcode = '42501';
  end if;
  if p_studio_name is null or p_contact_name is null or p_contact_email is null or p_contact_phone is null
    or (nullif(btrim(p_website_url), '') is not null and (
      p_website_url !~* '^https?://[^[:space:]/?#@]+([/?#][^[:space:]]*)?$'
      or p_website_url ~ '[[:space:]]'
    )) then raise exception 'Invalid business details' using errcode = '22023'; end if;
  update public.partners set studio_name = btrim(p_studio_name), contact_name = btrim(p_contact_name),
    contact_email = lower(btrim(p_contact_email)), contact_phone = btrim(p_contact_phone),
    website_url = nullif(btrim(p_website_url), '')
    where id = p_partner_id returning * into result;
  return result;
end $$;
revoke all on function public.update_partner_settings(uuid,text,text,text,text,text) from public, anon, service_role;
grant execute on function public.update_partner_settings(uuid,text,text,text,text,text) to authenticated;
