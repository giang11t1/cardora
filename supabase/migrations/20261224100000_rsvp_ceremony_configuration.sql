-- Ceremony choices are opt-in and must be checked against the exact saved snapshot.
create function public.validate_publication_rsvp_ceremonies(
  snapshot jsonb, attending boolean, responses jsonb, maximum numeric
) returns void language plpgsql set search_path = '' as $$
declare
  enabled boolean;
  events jsonb;
begin
  if jsonb_typeof(coalesce(responses, '[]'::jsonb)) <> 'array' then
    raise exception using errcode = '22023', message = 'Invalid ceremony selection';
  end if;
  responses := coalesce(responses, '[]'::jsonb);
  enabled := coalesce(
    snapshot#>'{theme_configuration,rsvpCeremonySelectionEnabled}',
    snapshot#>'{content,wedding,rsvp,ceremonySelectionEnabled}',
    'false'::jsonb
  ) = 'true'::jsonb;
  events := coalesce(snapshot#>'{theme_configuration,weddingEvents}', snapshot#>'{content,wedding,events}', '[]'::jsonb);
  if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(responses) > 20
    or (not enabled and jsonb_array_length(responses) <> 0)
    or (not attending and jsonb_array_length(responses) <> 0)
    or (enabled and attending and jsonb_array_length(responses) = 0) then
    raise exception using errcode = '22023', message = 'Invalid ceremony selection';
  end if;
  if exists (
    select 1 from jsonb_array_elements(responses) response
    where jsonb_typeof(response) is distinct from 'object'
      or jsonb_typeof(response->'eventId') is distinct from 'string'
      or jsonb_typeof(response->'attendeeCount') is distinct from 'number'
      or not exists (
        select 1 from jsonb_array_elements(events) event
        where event->>'id' = response->>'eventId'
          and coalesce(event->'visible', 'true'::jsonb) = 'true'::jsonb
      )
      or case when jsonb_typeof(response->'attendeeCount') = 'number'
        then (response->>'attendeeCount')::numeric not between 1 and maximum
          or trunc((response->>'attendeeCount')::numeric) <> (response->>'attendeeCount')::numeric
        else false end
  ) or exists (
    select response->>'eventId' from jsonb_array_elements(responses) response
    group by response->>'eventId' having count(*) > 1
  ) then raise exception using errcode = '22023', message = 'Invalid ceremony selection'; end if;
end
$$;
revoke all on function public.validate_publication_rsvp_ceremonies(jsonb,boolean,jsonb,numeric) from public, anon, authenticated;

create function public.validate_publication_rsvp_deadline(snapshot jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  deadline timestamptz;
  original_date timestamptz;
  current_date_value timestamptz;
begin
  if snapshot#>>'{theme_configuration,textFields,rsvp:deadline}' is not null then
    deadline := (snapshot#>>'{theme_configuration,textFields,rsvp:deadline}')::timestamptz;
  else
    deadline := (snapshot#>>'{content,wedding,rsvp,deadline}')::timestamptz;
    if snapshot#>>'{theme_configuration,weddingDate}' is not null
      or snapshot#>>'{content,draft,date}' is not null then
      original_date := (snapshot#>>'{content,wedding,couple,date}')::timestamptz;
      current_date_value := coalesce(
        snapshot#>>'{theme_configuration,weddingDate}',
        (snapshot#>>'{content,draft,date}') || substring(snapshot#>>'{content,wedding,couple,date}' from 11)
      )::timestamptz;
      deadline := deadline + (current_date_value - original_date);
    end if;
  end if;
  if deadline is null or deadline <= clock_timestamp() then
    raise exception using errcode = '22023', message = 'RSVP deadline has passed or is invalid';
  end if;
exception when invalid_datetime_format or datetime_field_overflow then
  raise exception using errcode = '22023', message = 'RSVP deadline has passed or is invalid';
end
$$;
revoke all on function public.validate_publication_rsvp_deadline(jsonb) from public, anon, authenticated;

create or replace function public.submit_publication_wedding_rsvp(
  p_publication_id uuid, p_slug text, p_full_name text, p_attending boolean,
  p_attendee_count integer, p_guest_side text, p_submission_key uuid, p_event_responses jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  publication public.invitation_publications%rowtype;
  rsvp_settings jsonb;
  maximum numeric;
  plan_key text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'RSVP submission must use the trusted server boundary';
  end if;
  if p_publication_id is null or p_slug is null or p_full_name is null
    or char_length(btrim(p_full_name)) not between 1 and 150
    or p_attending is null or p_attendee_count is null or p_guest_side is null
    or p_guest_side not in ('bride','groom','both') or p_submission_key is null then
    raise exception using errcode = '22023', message = 'Invalid RSVP response';
  end if;
  select * into publication from public.invitation_publications
  where id = p_publication_id and slug = p_slug and legacy = false and status = 'published'
  for share;
  if not found then raise exception using errcode = 'P0002', message = 'Published publication not found'; end if;
  if publication.expires_at is not null and publication.expires_at <= clock_timestamp() then
    raise exception using errcode = 'P0002', message = 'Publication has expired';
  end if;
  select e.package_id into plan_key
  from public.invitation_publication_entitlements e
  join public.payment_orders o on o.publication_id = publication.id
    and o.invitation_id = publication.invitation_id and o.user_id = publication.owner_id
    and o.wedding_slug = publication.slug and o.plan_key = e.package_id
    and o.status = 'paid' and o.fulfillment_status = 'completed'
    and o.paid_at is not null and o.fulfilled_at is not null
  where e.publication_id = publication.id and e.invitation_id = publication.invitation_id
    and e.owner_id = publication.owner_id and e.source = 'payment'
    and e.status = 'active' and e.expires_at > clock_timestamp()
  order by e.created_at desc limit 1;
  if plan_key is null then raise exception using errcode = 'P0002', message = 'Publication entitlement is unavailable'; end if;
  if plan_key not in ('premium','luxury') then
    raise exception using errcode = '22023', message = 'RSVP requires a qualifying plan';
  end if;
  rsvp_settings := publication.published_snapshot#>'{content,wedding,rsvp}';
  if jsonb_typeof(rsvp_settings) is distinct from 'object'
    or rsvp_settings->>'enabled' is distinct from 'true'
    or publication.published_snapshot#>>'{content,wedding,sections,rsvp}' is distinct from 'true'
    or jsonb_typeof(rsvp_settings->'maxGuests') is distinct from 'number' then
    raise exception using errcode = '22023', message = 'RSVP is disabled for this publication';
  end if;
  maximum := (rsvp_settings->>'maxGuests')::numeric;
  if maximum not between 1 and 100 or trunc(maximum) <> maximum
    or (p_attending and p_attendee_count not between 1 and maximum)
    or (not p_attending and p_attendee_count <> 0) then
    raise exception using errcode = '22023', message = 'Attendee count exceeds the publication limit';
  end if;
  perform public.validate_publication_rsvp_deadline(publication.published_snapshot);
  perform public.validate_publication_rsvp_ceremonies(publication.published_snapshot, p_attending, p_event_responses, maximum);
  insert into public.invitation_rsvps(
    invitation_id, publication_id, full_name, attending, attendee_count, guest_side, submission_key, event_responses
  ) values (
    publication.invitation_id, publication.id,
    regexp_replace(btrim(p_full_name), '[<>[:cntrl:]]', '', 'g'),
    p_attending, p_attendee_count, p_guest_side, p_submission_key::text,
    coalesce(p_event_responses, '[]'::jsonb)
  ) on conflict (publication_id, submission_key) where publication_id is not null do nothing;
end
$$;

alter function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid)
  rename to submit_public_wedding_rsvp_before_ceremony_configuration;
revoke all on function public.submit_public_wedding_rsvp_before_ceremony_configuration(text,text,boolean,integer,text,uuid) from public, anon, authenticated, service_role;

create function public.submit_legacy_wedding_rsvp_with_ceremonies(
  p_slug text, p_full_name text, p_attending boolean, p_attendee_count integer,
  p_guest_side text, p_submission_key uuid, p_event_responses jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  invitation public.invitations%rowtype;
  already_submitted boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'RSVP submission must use the trusted server boundary';
  end if;
  select * into invitation from public.invitations
    where wedding_slug = p_slug and status = 'published' and published_at is not null
    for share;
  if not found then raise exception using errcode = 'P0002', message = 'Published invitation not found'; end if;
  perform public.validate_publication_rsvp_deadline(invitation.published_snapshot);
  perform public.validate_publication_rsvp_ceremonies(
    invitation.published_snapshot, p_attending, p_event_responses,
    case when jsonb_typeof(invitation.published_snapshot#>'{content,wedding,rsvp,maxGuests}') = 'number'
      then (invitation.published_snapshot#>>'{content,wedding,rsvp,maxGuests}')::numeric else 0 end
  );
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(invitation.id::text || ':' || p_submission_key::text, 0));
  select exists (
    select 1 from public.invitation_rsvps r where r.invitation_id = invitation.id
      and r.submission_key = p_submission_key::text
      and (r.publication_id is null or r.publication_id in (
        select id from public.invitation_publications where invitation_id = invitation.id and legacy
      ))
  ) into already_submitted;
  perform public.submit_public_wedding_rsvp_before_ceremony_configuration(
    p_slug, p_full_name, p_attending, p_attendee_count, p_guest_side, p_submission_key
  );
  if not already_submitted then
    update public.invitation_rsvps set event_responses = coalesce(p_event_responses, '[]'::jsonb)
    where invitation_id = invitation.id and submission_key = p_submission_key::text
      and (publication_id is null or publication_id in (select id from public.invitation_publications where invitation_id = invitation.id and legacy));
  end if;
end
$$;
revoke all on function public.submit_legacy_wedding_rsvp_with_ceremonies(text,text,boolean,integer,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.submit_legacy_wedding_rsvp_with_ceremonies(text,text,boolean,integer,text,uuid,jsonb) to service_role;

create function public.submit_public_wedding_rsvp(
  p_slug text, p_full_name text, p_attending boolean, p_attendee_count integer,
  p_guest_side text, p_submission_key uuid
) returns void language sql security definer set search_path = '' as $$
  select public.submit_legacy_wedding_rsvp_with_ceremonies(
    p_slug, p_full_name, p_attending, p_attendee_count, p_guest_side, p_submission_key, '[]'::jsonb
  )
$$;
revoke all on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) to service_role;
