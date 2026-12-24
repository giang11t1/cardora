-- Resolve legacy and independent RSVPs through the public publication boundary.
create or replace function public.submit_publication_wedding_rsvp(
  p_publication_id uuid, p_slug text, p_full_name text, p_attending boolean,
  p_attendee_count integer, p_guest_side text, p_submission_key uuid, p_event_responses jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  publication public.invitation_publications%rowtype;
  available jsonb;
  rsvp_settings jsonb;
  maximum numeric;
  guest_name text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'RSVP submission must use the trusted server boundary';
  end if;
  guest_name := regexp_replace(btrim(p_full_name), '[<>[:cntrl:]]', '', 'g');
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or char_length(p_slug) not between 3 and 60
    or guest_name is null or char_length(btrim(guest_name)) not between 1 and 150
    or p_attending is null or p_attendee_count is null or p_submission_key is null
    or p_guest_side is null or p_guest_side not in ('bride','groom','both') then
    raise exception using errcode = '22023', message = 'Invalid RSVP response';
  end if;
  select * into publication from public.invitation_publications
    where slug = p_slug and (p_publication_id is null or id = p_publication_id)
    for share;
  if not found or publication.status <> 'published' then
    raise exception using errcode = 'P0002', message = 'Published publication not found';
  end if;
  available := public.get_published_invitation(p_slug);
  if available->>'status' = 'expired'
    or (publication.expires_at is not null and publication.expires_at <= clock_timestamp()) then
    raise exception using errcode = 'P0003', message = 'Publication has expired';
  end if;
  if available is null or available->>'publication_id' is distinct from publication.id::text then
    raise exception using errcode = 'P0002', message = 'Publication entitlement is unavailable';
  end if;
  if coalesce(available->>'plan', '') not in ('premium','luxury') then
    raise exception using errcode = 'P0004', message = 'RSVP requires a qualifying plan';
  end if;
  rsvp_settings := publication.published_snapshot#>'{content,wedding,rsvp}';
  if jsonb_typeof(rsvp_settings) is distinct from 'object'
    or rsvp_settings->>'enabled' is distinct from 'true'
    or publication.published_snapshot#>>'{content,wedding,sections,rsvp}' is distinct from 'true' then
    raise exception using errcode = 'P0004', message = 'RSVP is disabled for this publication';
  end if;
  if jsonb_typeof(rsvp_settings->'maxGuests') is distinct from 'number' then
    raise exception using errcode = '22023', message = 'Invalid RSVP guest limit';
  end if;
  maximum := (rsvp_settings->>'maxGuests')::numeric;
  if maximum not between 1 and 100 or trunc(maximum) <> maximum
    or (p_attending and p_attendee_count not between 1 and maximum)
    or (not p_attending and p_attendee_count <> 0) then
    raise exception using errcode = '22023', message = 'Attendee count exceeds the publication limit';
  end if;
  begin
    perform public.validate_publication_rsvp_deadline(publication.published_snapshot);
  exception when sqlstate '22023' then
    raise exception using errcode = 'P0005', message = 'RSVP deadline has passed or is invalid';
  end;
  perform public.validate_publication_rsvp_ceremonies(
    publication.published_snapshot, p_attending, p_event_responses, maximum
  );
  insert into public.invitation_rsvps(
    invitation_id, publication_id, full_name, attending, attendee_count,
    guest_side, submission_key, event_responses
  ) values (
    publication.invitation_id, publication.id, btrim(guest_name), p_attending,
    p_attendee_count, p_guest_side, p_submission_key::text, coalesce(p_event_responses, '[]'::jsonb)
  ) on conflict (publication_id, submission_key) where publication_id is not null do nothing;
end
$$;
revoke all on function public.submit_publication_wedding_rsvp(uuid,text,text,boolean,integer,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.submit_publication_wedding_rsvp(uuid,text,text,boolean,integer,text,uuid,jsonb) to service_role;

-- Old clients and server deployments keep the same signatures, but not the old checks.
create or replace function public.submit_legacy_wedding_rsvp_with_ceremonies(
  p_slug text, p_full_name text, p_attending boolean, p_attendee_count integer,
  p_guest_side text, p_submission_key uuid, p_event_responses jsonb
) returns void language sql security definer set search_path = '' as $$
  select public.submit_publication_wedding_rsvp(
    null, p_slug, p_full_name, p_attending, p_attendee_count, p_guest_side, p_submission_key, p_event_responses
  )
$$;
revoke all on function public.submit_legacy_wedding_rsvp_with_ceremonies(text,text,boolean,integer,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.submit_legacy_wedding_rsvp_with_ceremonies(text,text,boolean,integer,text,uuid,jsonb) to service_role;

create or replace function public.submit_public_wedding_rsvp(
  p_slug text, p_full_name text, p_attending boolean, p_attendee_count integer,
  p_guest_side text, p_submission_key uuid
) returns void language sql security definer set search_path = '' as $$
  select public.submit_publication_wedding_rsvp(
    null, p_slug, p_full_name, p_attending, p_attendee_count, p_guest_side, p_submission_key, '[]'::jsonb
  )
$$;
revoke all on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) to service_role;
