-- PostgreSQL has jsonb_object_keys(), but no jsonb_object_length() built-in.
-- This helper returns -1 for non-objects so malformed snapshots fail validation
-- instead of raising a type error. Existing migration files remain untouched.
create or replace function public.jsonb_object_key_count(input_value jsonb)
returns integer
language sql immutable parallel safe set search_path = '' as $$
  select case
    when pg_catalog.jsonb_typeof(input_value) = 'object'
      then (select pg_catalog.count(*)::integer from pg_catalog.jsonb_object_keys(input_value))
    else -1
  end
$$;
revoke all on function public.jsonb_object_key_count(jsonb) from public, anon, authenticated;

-- Replace the publisher with the same authorization, entitlement, snapshot
-- allowlist and exact-asset checks, using PostgreSQL-compatible key counts.
create or replace function public.publish_wedding_invitation(
  target_id uuid, target_owner uuid, candidate text, snapshot jsonb, asset_paths text[]
)
returns void language plpgsql security definer set search_path = '' as $$
declare expected_paths text[]; submitted_paths text[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Publishing must use the trusted server authorization boundary';
  end if;
  if target_id is null or target_owner is null or candidate is null
    or char_length(candidate) not between 3 and 60
    or candidate !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or candidate in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www') then
    raise exception using errcode = '22023', message = 'Invalid wedding slug';
  end if;
  if snapshot is null or jsonb_typeof(snapshot) <> 'object' or pg_column_size(snapshot) > 4194304
    or public.jsonb_object_key_count(snapshot) <> 4
    or (snapshot - array['content','theme_configuration','title','version']) <> '{}'::jsonb
    or snapshot->>'version' is distinct from '1'
    or jsonb_typeof(snapshot->'title') is distinct from 'string'
    or char_length(btrim(snapshot->>'title')) not between 1 and 200
    or jsonb_typeof(snapshot->'theme_configuration') <> 'object'
    or jsonb_typeof(snapshot->'content') <> 'object'
    or public.jsonb_object_key_count(snapshot->'content') <> 5
    or ((snapshot->'content') - array['artwork','draft','images','version','wedding']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding}') is distinct from 'object'
    or public.jsonb_object_key_count(snapshot#>'{content,wedding}') <> 11
    or ((snapshot#>'{content,wedding}') - array['id','couple','events','loveStory','gallery','theme','music','rsvp','guestbook','gift','sections']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple}') is distinct from 'object'
    or public.jsonb_object_key_count(snapshot#>'{content,wedding,couple}') <> 6
    or ((snapshot#>'{content,wedding,couple}') - array['bride','groom','headline','date','heroImage','closingMessage']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple,bride}') is distinct from 'object'
    or public.jsonb_object_key_count(snapshot#>'{content,wedding,couple,bride}') <> 4
    or ((snapshot#>'{content,wedding,couple,bride}') - array['name','fullName','introduction','photo']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple,groom}') is distinct from 'object'
    or public.jsonb_object_key_count(snapshot#>'{content,wedding,couple,groom}') <> 4
    or ((snapshot#>'{content,wedding,couple,groom}') - array['name','fullName','introduction','photo']) <> '{}'::jsonb
    or public.jsonb_object_key_count(snapshot#>'{content,wedding,rsvp}') <> 3
    or ((snapshot#>'{content,wedding,rsvp}') - array['enabled','maxGuests','deadline']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,rsvp,enabled}') is distinct from 'boolean'
    or jsonb_typeof(snapshot#>'{content,wedding,rsvp,maxGuests}') is distinct from 'number'
    or (case when jsonb_typeof(snapshot#>'{content,wedding,rsvp,maxGuests}') = 'number'
      then (snapshot#>>'{content,wedding,rsvp,maxGuests}')::numeric not between 1 and 100
        or trunc((snapshot#>>'{content,wedding,rsvp,maxGuests}')::numeric) <> (snapshot#>>'{content,wedding,rsvp,maxGuests}')::numeric
      else true end)
    or jsonb_typeof(snapshot#>'{content,wedding,guestbook,enabled}') is distinct from 'boolean'
    or snapshot#>>'{content,wedding,guestbook,enabled}' is distinct from 'false'
    or (case when jsonb_typeof(snapshot#>'{content,wedding,guestbook,entries}') = 'array'
      then jsonb_array_length(snapshot#>'{content,wedding,guestbook,entries}') <> 0
      else true end)
    or jsonb_typeof(snapshot#>'{content,wedding,sections,rsvp}') is distinct from 'boolean'
    or snapshot#>>'{content,wedding,sections,rsvp}' is distinct from snapshot#>>'{content,wedding,rsvp,enabled}'
    or snapshot#>>'{content,wedding,sections,guestbook}' is distinct from 'false' then
    raise exception using errcode = '22023', message = 'Invalid or unsafe public invitation snapshot';
  end if;

  if not exists (
    select 1 from public.invitation_publication_entitlements e
    where e.owner_id = target_owner and e.invitation_id = target_id
      and e.status = 'active' and e.expires_at > now()
  ) then raise insufficient_privilege using message = 'No active publishing entitlement'; end if;
  if not exists (select 1 from public.invitations i where i.id = target_id and i.owner_id = target_owner for update) then
    raise no_data_found using message = 'Invitation not found for authorized owner';
  end if;
  if asset_paths is null then raise exception using errcode = '22023', message = 'Asset list is required'; end if;
  if exists (
    select 1 from unnest(asset_paths) p
    where p !~ ('^' || target_owner::text || '/' || target_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
  ) then raise exception using errcode = '22023', message = 'Asset belongs to a different account or invitation'; end if;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into expected_paths
    from public.snapshot_storage_paths(snapshot) p;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into submitted_paths from unnest(asset_paths) p;
  if expected_paths is distinct from submitted_paths then
    raise exception using errcode = '22023', message = 'Snapshot assets must exactly match authorized asset paths';
  end if;
  if exists (
    select 1 from unnest(submitted_paths) p
    where not exists (select 1 from storage.objects o where o.bucket_id = 'invitation-assets' and o.name = p)
  ) then raise exception using errcode = '22023', message = 'A published asset does not exist in the private bucket'; end if;

  update public.invitations i set wedding_slug = candidate, status = 'published', published_at = now(), published_snapshot = snapshot
    where i.id = target_id and i.owner_id = target_owner;
  if not found then raise no_data_found using message = 'Invitation not found'; end if;
  delete from public.invitation_published_assets where invitation_id = target_id;
  insert into public.invitation_published_assets(owner_id, invitation_id, object_name)
    select target_owner, target_id, p from unnest(submitted_paths) p;
end
$$;
revoke all on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) to service_role;

-- The earlier rate-limit function also had an empty search_path and used an
-- unqualified table name. Replace it so SECURITY DEFINER resolves only trusted objects.
create or replace function public.consume_invitation_rsvp_rate_limit(p_client_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare attempt_count integer;
begin
  if p_client_key !~ '^[a-f0-9]{64}$' then raise exception 'Invalid rate limit key'; end if;
  delete from public.invitation_rsvp_rate_limits where window_started_at < now() - interval '1 day';
  insert into public.invitation_rsvp_rate_limits(client_key) values (p_client_key)
  on conflict (client_key) do update set
    window_started_at = case when now() - public.invitation_rsvp_rate_limits.window_started_at >= interval '1 minute' then now() else public.invitation_rsvp_rate_limits.window_started_at end,
    attempts = case when now() - public.invitation_rsvp_rate_limits.window_started_at >= interval '1 minute' then 1 else least(public.invitation_rsvp_rate_limits.attempts + 1, 11) end
  returning attempts into attempt_count;
  return attempt_count <= 10;
end $$;
revoke all on function public.consume_invitation_rsvp_rate_limit(text) from public, anon, authenticated;
grant execute on function public.consume_invitation_rsvp_rate_limit(text) to service_role;

-- Lock the invitation through the RSVP insert. This serializes submissions with
-- unpublish/update operations and enforces the published snapshot's RSVP rules.
create or replace function public.submit_public_wedding_rsvp(
  p_slug text, p_full_name text, p_attending boolean, p_attendee_count integer,
  p_guest_side text, p_submission_key uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_invitation_id uuid; rsvp_settings jsonb; maximum numeric;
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
  if not found then raise exception using errcode = 'P0002', message = 'Published invitation not found'; end if;
  if jsonb_typeof(rsvp_settings) is distinct from 'object'
    or rsvp_settings->>'enabled' is distinct from 'true'
    or jsonb_typeof(rsvp_settings->'maxGuests') is distinct from 'number' then
    raise exception using errcode = '22023', message = 'RSVP is disabled for this invitation';
  end if;
  maximum := (rsvp_settings->>'maxGuests')::numeric;
  if maximum not between 1 and 100 or trunc(maximum) <> maximum then
    raise exception using errcode = '22023', message = 'Published RSVP limit is invalid';
  end if;
  if (p_attending and p_attendee_count not between 1 and maximum)
    or (not p_attending and p_attendee_count <> 0) then
    raise exception using errcode = '22023', message = 'Attendee count exceeds the invitation limit';
  end if;
  insert into public.invitation_rsvps(invitation_id, full_name, attending, attendee_count, guest_side, submission_key)
    values (v_invitation_id, regexp_replace(btrim(p_full_name), '[<>[:cntrl:]]', '', 'g'), p_attending, p_attendee_count, p_guest_side, p_submission_key::text)
    on conflict (invitation_id, submission_key) do nothing;
end
$$;
revoke all on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid) to service_role;

-- Only the definer function can write; client and server admin queries cannot
-- bypass the invitation lock and snapshot validation by inserting directly.
revoke insert on public.invitation_rsvps from service_role;
