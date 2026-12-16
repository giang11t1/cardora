-- A paid record controls access once one exists; legacy publications have none.
create function public.paid_entitlement_unexpired(entitlement_status text, expiration timestamptz, checked_at timestamptz)
returns boolean language sql immutable set search_path = '' as $$
  select entitlement_status = 'active' and expiration > checked_at
$$;
revoke all on function public.paid_entitlement_unexpired(text,timestamptz,timestamptz) from public, anon, authenticated;

create function public.invitation_paid_access(target_id uuid, target_owner uuid)
returns boolean language sql volatile security definer set search_path = '' as $$
  select not exists (
    select 1 from public.invitation_publication_entitlements e
    where e.invitation_id = target_id and e.owner_id = target_owner and e.source = 'payment'
  ) or exists (
    select 1 from public.invitation_publication_entitlements e
    where e.invitation_id = target_id and e.owner_id = target_owner and e.source = 'payment'
      and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
  )
$$;
revoke all on function public.invitation_paid_access(uuid,uuid) from public, anon, authenticated;

create or replace function public.get_published_invitation(candidate text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare result jsonb;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);
  select case when public.invitation_paid_access(i.id, i.owner_id)
    then jsonb_build_object('template_id', i.template_id, 'snapshot', i.published_snapshot)
    else jsonb_build_object('status', 'expired') end into result
  from public.invitations i
  where i.wedding_slug = candidate and i.status = 'published'
    and i.published_at is not null and i.published_snapshot is not null
  limit 1;
  return result;
end
$$;

create or replace function public.is_published_invitation_asset(object_name text)
returns boolean language sql volatile security definer set search_path = '' as $$
  select case
    when object_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp3|wav|ogg|m4a)$' then false
    else exists (
      select 1 from public.invitation_published_assets a
      join public.invitations i on i.id = a.invitation_id and i.owner_id = a.owner_id
      where a.object_name = $1 and a.owner_id::text = split_part($1, '/', 1)
        and a.invitation_id::text = split_part($1, '/', 2)
        and i.status = 'published' and i.published_at is not null and i.published_snapshot is not null
        and public.invitation_paid_access(i.id, i.owner_id)
    )
  end
$$;

-- Public storage signing produces bearer URLs that remain valid after expiry.
drop policy if exists "Published invitation assets can be signed publicly" on storage.objects;

alter function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid)
  rename to submit_public_wedding_rsvp_before_expiration;
revoke all on function public.submit_public_wedding_rsvp_before_expiration(text,text,boolean,integer,text,uuid)
  from public, anon, authenticated, service_role;

create function public.submit_public_wedding_rsvp(
  p_slug text, p_full_name text, p_attending boolean, p_attendee_count integer,
  p_guest_side text, p_submission_key uuid
) returns void language plpgsql security definer set search_path = '' as $$
declare invitation_id uuid; invitation_owner uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'RSVP submission must use the trusted server boundary';
  end if;
  select i.id, i.owner_id into invitation_id, invitation_owner
    from public.invitations i where i.wedding_slug = p_slug and i.status = 'published'
      and i.published_at is not null and i.published_snapshot is not null for share;
  if not found or not public.invitation_paid_access(invitation_id, invitation_owner) then
    raise exception using errcode = 'P0002', message = 'Published invitation not found';
  end if;
  perform public.submit_public_wedding_rsvp_before_expiration(
    p_slug, p_full_name, p_attending, p_attendee_count, p_guest_side, p_submission_key
  );
end
$$;
revoke all on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) to service_role;
