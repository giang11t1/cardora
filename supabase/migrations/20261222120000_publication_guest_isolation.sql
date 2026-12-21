alter table public.invitation_rsvps
  add column event_responses jsonb not null default '[]'::jsonb
    check (jsonb_typeof(event_responses) = 'array');

alter table public.invitation_rsvps
  drop constraint if exists invitation_rsvps_invitation_id_submission_key_key;
create unique index invitation_rsvps_publication_submission_key_idx
  on public.invitation_rsvps(publication_id, submission_key)
  where publication_id is not null;

create or replace function public.get_published_invitation(candidate text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  publication public.invitation_publications%rowtype;
  has_valid_entitlement boolean;
  is_bilingual boolean;
  resolved_plan text;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);
  if candidate is null or candidate !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then return null; end if;
  select * into publication from public.invitation_publications where slug = candidate;
  if not found or publication.status <> 'published' then return null; end if;

  if publication.legacy then
    select e.package_id into resolved_plan
    from public.invitation_publication_entitlements e
    join public.payment_orders o on o.invitation_id = e.invitation_id and o.user_id = e.owner_id
      and o.wedding_slug = publication.slug and o.plan_key = e.package_id
      and (o.publication_id is null or o.publication_id = publication.id)
      and o.status = 'paid' and o.fulfillment_status = 'completed'
      and o.paid_at is not null and o.fulfilled_at is not null
    where e.invitation_id = publication.invitation_id and e.owner_id = publication.owner_id
      and (e.publication_id is null or e.publication_id = publication.id) and e.source = 'payment'
      and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
    order by e.created_at desc limit 1;
    if resolved_plan is null and exists (
      select 1 from public.invitation_publication_entitlements e
      where e.invitation_id = publication.invitation_id and e.owner_id = publication.owner_id
        and e.source = 'payment'
    ) then
      return jsonb_build_object('status', 'expired', 'publication_id', publication.id, 'legacy', true);
    end if;
    select coalesce(resolved_plan = 'luxury' and publication.published_snapshot @> '{"bilingual":true}'::jsonb, false)
      into is_bilingual;
    return jsonb_build_object(
      'publication_id', publication.id, 'legacy', true, 'template_id', publication.template_id,
      'snapshot', publication.published_snapshot, 'bilingual', is_bilingual,
      'plan', coalesce(resolved_plan, 'basic')
    );
  end if;

  select e.package_id into resolved_plan
  from public.invitation_publication_entitlements e
  join public.payment_orders o on o.publication_id = publication.id
    and o.invitation_id = publication.invitation_id and o.user_id = publication.owner_id
    and o.wedding_slug = publication.slug and o.plan_key = e.package_id
    and o.status = 'paid' and o.fulfillment_status = 'completed'
    and o.paid_at is not null and o.fulfilled_at is not null
  where e.publication_id = publication.id and e.invitation_id = publication.invitation_id
    and e.owner_id = publication.owner_id and e.source = 'payment'
    and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
    and (publication.expires_at is null or publication.expires_at > clock_timestamp())
  order by e.created_at desc limit 1;
  has_valid_entitlement := resolved_plan is not null;
  if not has_valid_entitlement then
    if (publication.expires_at is not null and publication.expires_at <= clock_timestamp())
      or exists (
        select 1 from public.invitation_publication_entitlements e
        where e.publication_id = publication.id and e.invitation_id = publication.invitation_id
          and e.owner_id = publication.owner_id and e.source = 'payment'
          and not public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
      ) then
      return jsonb_build_object('status', 'expired', 'publication_id', publication.id, 'legacy', false);
    end if;
    return null;
  end if;

  select resolved_plan = 'luxury' and publication.published_snapshot @> '{"bilingual":true}'::jsonb
    into is_bilingual;
  return jsonb_build_object(
    'publication_id', publication.id, 'legacy', false, 'template_id', publication.template_id,
    'snapshot', publication.published_snapshot, 'bilingual', coalesce(is_bilingual, false),
    'plan', resolved_plan
  );
end
$$;
revoke all on function public.get_published_invitation(text) from public, anon, authenticated;
grant execute on function public.get_published_invitation(text) to anon, authenticated, service_role;

create or replace function public.submit_public_wedding_rsvp(
  p_slug text, p_full_name text, p_attending boolean, p_attendee_count integer,
  p_guest_side text, p_submission_key uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_invitation_id uuid;
  rsvp_settings jsonb;
  maximum numeric;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'RSVP submission must use the trusted server boundary';
  end if;
  if p_slug is null or char_length(p_slug) not between 3 and 60 or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_full_name is null or char_length(btrim(p_full_name)) not between 1 and 150
    or p_attending is null or p_attendee_count is null or p_guest_side is null or p_submission_key is null
    or p_guest_side not in ('bride','groom','both') then
    raise exception using errcode = '22023', message = 'Invalid RSVP response';
  end if;
  select i.id, i.published_snapshot#>'{content,wedding,rsvp}'
    into v_invitation_id, rsvp_settings
  from public.invitations i
  where i.wedding_slug = p_slug and i.status = 'published'
    and i.published_at is not null and i.published_snapshot is not null
  for share;
  if not found or exists (
    select 1 from public.invitation_publication_entitlements e
    where e.invitation_id = v_invitation_id and e.source = 'payment'
  ) and not exists (
    select 1
    from public.invitation_publications p
    join public.invitation_publication_entitlements e on e.publication_id = p.id
      and e.invitation_id = p.invitation_id and e.owner_id = p.owner_id
    where p.invitation_id = v_invitation_id and p.legacy
      and p.slug = p_slug and e.source = 'payment'
      and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
  ) then
    raise exception using errcode = 'P0002', message = 'Published invitation not found';
  end if;
  if jsonb_typeof(rsvp_settings) is distinct from 'object'
    or rsvp_settings->>'enabled' is distinct from 'true'
    or jsonb_typeof(rsvp_settings->'maxGuests') is distinct from 'number' then
    raise exception using errcode = '22023', message = 'RSVP is disabled for this invitation';
  end if;
  maximum := (rsvp_settings->>'maxGuests')::numeric;
  if maximum not between 1 and 100 or trunc(maximum) <> maximum
    or (p_attending and p_attendee_count not between 1 and maximum)
    or (not p_attending and p_attendee_count <> 0) then
    raise exception using errcode = '22023', message = 'Attendee count exceeds the invitation limit';
  end if;
  insert into public.invitation_rsvps(
    invitation_id, full_name, attending, attendee_count, guest_side, submission_key
  ) values (
    v_invitation_id, regexp_replace(btrim(p_full_name), '[<>[:cntrl:]]', '', 'g'),
    p_attending, p_attendee_count, p_guest_side, p_submission_key::text
  ) on conflict (publication_id, submission_key) where publication_id is not null do nothing;
end
$$;
revoke all on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) to service_role;

create function public.submit_publication_wedding_rsvp(
  p_publication_id uuid, p_slug text, p_full_name text, p_attending boolean,
  p_attendee_count integer, p_guest_side text, p_submission_key uuid, p_event_responses jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  publication public.invitation_publications%rowtype;
  rsvp_settings jsonb;
  maximum numeric;
  plan_key text;
  event_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'RSVP submission must use the trusted server boundary';
  end if;
  if p_publication_id is null or p_slug is null or p_full_name is null
    or char_length(btrim(p_full_name)) not between 1 and 150
    or p_attending is null or p_attendee_count is null or p_guest_side is null
    or p_guest_side not in ('bride','groom','both')
    or p_submission_key is null or jsonb_typeof(coalesce(p_event_responses, '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_event_responses, '[]'::jsonb)) > 20 then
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
  select count(*) into event_count from jsonb_array_elements(coalesce(p_event_responses, '[]'::jsonb)) response
  where jsonb_typeof(response) is distinct from 'object'
    or jsonb_typeof(response->'eventId') is distinct from 'string'
    or jsonb_typeof(response->'attendeeCount') is distinct from 'number'
    or not exists (
      select 1
      from jsonb_array_elements(publication.published_snapshot#>'{content,wedding,events}') event
      where jsonb_typeof(event->'id') = 'string' and event->>'id' = response->>'eventId'
    )
    or case when jsonb_typeof(response->'attendeeCount') = 'number'
      then (response->>'attendeeCount')::numeric not between 1 and maximum
        or trunc((response->>'attendeeCount')::numeric) <> (response->>'attendeeCount')::numeric
      else false end;
  if event_count > 0 then raise exception using errcode = '22023', message = 'Invalid ceremony selection'; end if;
  if (p_attending and jsonb_array_length(coalesce(p_event_responses, '[]'::jsonb)) = 0
      and jsonb_array_length(coalesce(publication.published_snapshot#>'{content,wedding,events}', '[]'::jsonb)) > 0)
    or (not p_attending and jsonb_array_length(coalesce(p_event_responses, '[]'::jsonb)) > 0) then
    raise exception using errcode = '22023', message = 'Invalid ceremony selection';
  end if;
  if exists (
    select response->>'eventId' from jsonb_array_elements(coalesce(p_event_responses, '[]'::jsonb)) response
    group by response->>'eventId' having count(*) > 1
  ) then raise exception using errcode = '22023', message = 'Duplicate ceremony selection'; end if;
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
revoke all on function public.submit_publication_wedding_rsvp(uuid,text,text,boolean,integer,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.submit_publication_wedding_rsvp(uuid,text,text,boolean,integer,text,uuid,jsonb) to service_role;

create function public.get_publication_guestbook(p_publication_id uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare publication public.invitation_publications%rowtype; plan_key text;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);
  select * into publication from public.invitation_publications
  where id = p_publication_id and slug = p_slug and legacy = false and status = 'published';
  if not found or (publication.expires_at is not null and publication.expires_at <= clock_timestamp()) then return null; end if;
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
  if plan_key is null or plan_key not in ('premium','luxury')
    or publication.published_snapshot#>>'{content,wedding,guestbook,enabled}' is distinct from 'true'
    or publication.published_snapshot#>>'{content,wedding,sections,guestbook}' is distinct from 'true'
    or publication.published_snapshot#>>'{theme_configuration,liveWishes,guestbookEnabled}' is distinct from 'true'
    or publication.published_snapshot#>>'{theme_configuration,liveWishes,enabled}' is distinct from 'true' then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', entry.id, 'name', entry.author_name, 'message', entry.message, 'createdAt', entry.created_at
    ) order by entry.created_at desc)
    from (
      select id, author_name, message, created_at from public.invitation_guestbook_entries
      where publication_id = publication.id order by created_at desc limit 100
    ) entry
  ), '[]'::jsonb);
end
$$;
revoke all on function public.get_publication_guestbook(uuid,text) from public, anon, authenticated;
grant execute on function public.get_publication_guestbook(uuid,text) to service_role;

create function public.submit_publication_guestbook(
  p_publication_id uuid, p_slug text, p_author_name text, p_message text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare publication public.invitation_publications%rowtype; plan_key text; entry_id uuid; submitted_at timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Guestbook submission must use the trusted server boundary';
  end if;
  if p_publication_id is null or p_slug is null
    or char_length(btrim(coalesce(p_author_name, ''))) not between 1 and 60
    or char_length(btrim(coalesce(p_message, ''))) not between 1 and 500
    or p_author_name ~ '[<>]' or p_message ~ '[<>]' then
    raise exception using errcode = '22023', message = 'Invalid guestbook message';
  end if;
  select * into publication from public.invitation_publications
  where id = p_publication_id and slug = p_slug and legacy = false and status = 'published'
  for share;
  if not found or (publication.expires_at is not null and publication.expires_at <= clock_timestamp()) then
    raise exception using errcode = 'P0002', message = 'Published publication not found';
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
  if plan_key not in ('premium','luxury')
    or publication.published_snapshot#>>'{content,wedding,guestbook,enabled}' is distinct from 'true'
    or publication.published_snapshot#>>'{content,wedding,sections,guestbook}' is distinct from 'true'
    or publication.published_snapshot#>>'{theme_configuration,liveWishes,guestbookEnabled}' is distinct from 'true'
    or publication.published_snapshot#>>'{theme_configuration,liveWishes,enabled}' is distinct from 'true'
    or publication.published_snapshot#>>'{theme_configuration,liveWishes,allowSubmissions}' is distinct from 'true' then
    raise exception using errcode = '22023', message = 'Guestbook is disabled for this publication';
  end if;
  insert into public.invitation_guestbook_entries(publication_id, author_name, message)
  values (publication.id, regexp_replace(btrim(p_author_name), '[<>[:cntrl:]]', '', 'g'),
    regexp_replace(btrim(p_message), '[<>[:cntrl:]]', '', 'g'))
  returning id, created_at into entry_id, submitted_at;
  return jsonb_build_object('id', entry_id, 'name', regexp_replace(btrim(p_author_name), '[<>[:cntrl:]]', '', 'g'),
    'message', regexp_replace(btrim(p_message), '[<>[:cntrl:]]', '', 'g'), 'createdAt', submitted_at);
end
$$;
revoke all on function public.submit_publication_guestbook(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_publication_guestbook(uuid,text,text,text) to service_role;
