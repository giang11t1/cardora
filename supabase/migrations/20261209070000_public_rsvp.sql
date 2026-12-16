-- Public invitation RSVP records. Existing manually managed guest data is retained.
create table public.invitation_rsvps (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.invitations(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 150),
  attending boolean not null,
  attendee_count integer not null check (attendee_count between 0 and 100),
  guest_side text not null check (guest_side in ('bride', 'groom', 'both')),
  submitted_at timestamptz not null default now(),
  submission_key text not null check (char_length(submission_key) between 32 and 100),
  unique (invitation_id, submission_key),
  check ((attending and attendee_count between 1 and 100) or (not attending and attendee_count = 0))
);
create index invitation_rsvps_dashboard_idx on public.invitation_rsvps(invitation_id, submitted_at desc);
alter table public.invitation_rsvps enable row level security;
revoke all on public.invitation_rsvps from public, anon, authenticated;
grant select on public.invitation_rsvps to authenticated;
grant select, insert on public.invitation_rsvps to service_role;
create policy "RSVP owners can read" on public.invitation_rsvps for select to authenticated
  using (exists (select 1 from public.invitations i where i.id = invitation_id and i.owner_id = (select auth.uid())));

-- Retain legacy guest rows, but this feature no longer exposes manual CRUD.
revoke insert, update, delete on public.invitation_guests, public.invitation_event_refs, public.invitation_guest_events from authenticated;
revoke execute on function public.save_invitation_guest(uuid, uuid, jsonb, jsonb) from authenticated;

-- Atomic server-only rate limit, keyed by the application hash of the requester address.
create table public.invitation_rsvp_rate_limits (
  client_key text primary key check (char_length(client_key) = 64),
  window_started_at timestamptz not null default now(),
  attempts integer not null check (attempts between 1 and 11)
);
alter table public.invitation_rsvp_rate_limits enable row level security;
revoke all on public.invitation_rsvp_rate_limits from public, anon, authenticated;
create function public.consume_invitation_rsvp_rate_limit(p_client_key text)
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

-- Keep publishing's existing owner, entitlement, asset and snapshot checks while
-- allowing the RSVP section to be present in the public invitation snapshot.
create or replace function public.publish_wedding_invitation(
  target_id uuid, target_owner uuid, candidate text, snapshot jsonb, asset_paths text[]
)
returns void language plpgsql security definer set search_path = ''
as $$
declare expected_paths text[]; submitted_paths text[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise insufficient_privilege using message = 'Publishing must use the trusted server authorization boundary'; end if;
  if target_id is null or target_owner is null or candidate is null or char_length(candidate) not between 3 and 60
    or candidate !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or candidate in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www') then
    raise exception using errcode = '22023', message = 'Invalid wedding slug';
  end if;
  if snapshot is null or jsonb_typeof(snapshot) <> 'object' or pg_column_size(snapshot) > 4194304
    or jsonb_object_length(snapshot) <> 4 or (snapshot - array['content','theme_configuration','title','version']) <> '{}'::jsonb or snapshot->>'version' is distinct from '1'
    or jsonb_typeof(snapshot->'title') is distinct from 'string' or char_length(btrim(snapshot->>'title')) not between 1 and 200
    or jsonb_typeof(snapshot->'theme_configuration') <> 'object' or jsonb_typeof(snapshot->'content') <> 'object'
    or jsonb_object_length(snapshot->'content') <> 5 or ((snapshot->'content') - array['artwork','draft','images','version','wedding']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding}') is distinct from 'object' or jsonb_object_length(snapshot#>'{content,wedding}') <> 11
    or (snapshot#>'{content,wedding}' - array['id','couple','events','loveStory','gallery','theme','music','rsvp','guestbook','gift','sections']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple}') is distinct from 'object' or jsonb_object_length(snapshot#>'{content,wedding,couple}') <> 6
    or (snapshot#>'{content,wedding,couple}' - array['bride','groom','headline','date','heroImage','closingMessage']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple,bride}') is distinct from 'object' or jsonb_object_length(snapshot#>'{content,wedding,couple,bride}') <> 4
    or (snapshot#>'{content,wedding,couple,bride}' - array['name','fullName','introduction','photo']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,couple,groom}') is distinct from 'object' or jsonb_object_length(snapshot#>'{content,wedding,couple,groom}') <> 4
    or (snapshot#>'{content,wedding,couple,groom}' - array['name','fullName','introduction','photo']) <> '{}'::jsonb
    or jsonb_typeof(snapshot#>'{content,wedding,rsvp}') is distinct from 'object'
    or jsonb_typeof(snapshot#>'{content,wedding,rsvp,enabled}') is distinct from 'boolean'
    or jsonb_typeof(snapshot#>'{content,wedding,rsvp,maxGuests}') is distinct from 'number'
    or (snapshot#>>'{content,wedding,rsvp,maxGuests}')::integer not between 1 and 100
    or snapshot#>>'{content,wedding,guestbook,enabled}' is distinct from 'false'
    or jsonb_array_length(coalesce(snapshot#>'{content,wedding,guestbook,entries}', '[]'::jsonb)) <> 0
    or jsonb_typeof(snapshot#>'{content,wedding,sections,rsvp}') is distinct from 'boolean'
    or snapshot#>>'{content,wedding,sections,guestbook}' is distinct from 'false' then
    raise exception using errcode = '22023', message = 'Invalid or unsafe public invitation snapshot';
  end if;
  if not exists (select 1 from public.invitation_publication_entitlements e where e.owner_id = target_owner and e.invitation_id = target_id and e.status = 'active' and e.expires_at > now()) then
    raise insufficient_privilege using message = 'No active publishing entitlement';
  end if;
  if not exists (select 1 from public.invitations i where i.id = target_id and i.owner_id = target_owner for update) then raise no_data_found using message = 'Invitation not found for authorized owner'; end if;
  if asset_paths is null then raise exception using errcode = '22023', message = 'Asset list is required'; end if;
  if exists (select 1 from unnest(asset_paths) p where p !~ ('^' || target_owner::text || '/' || target_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')) then raise exception using errcode = '22023', message = 'Asset belongs to a different account or invitation'; end if;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into expected_paths from public.snapshot_storage_paths(snapshot) p;
  select coalesce(array_agg(distinct p order by p), array[]::text[]) into submitted_paths from unnest(asset_paths) p;
  if expected_paths is distinct from submitted_paths then raise exception using errcode = '22023', message = 'Snapshot assets must exactly match authorized asset paths'; end if;
  if exists (select 1 from unnest(submitted_paths) p where not exists (select 1 from storage.objects o where o.bucket_id = 'invitation-assets' and o.name = p)) then raise exception using errcode = '22023', message = 'A published asset does not exist in the private bucket'; end if;
  update public.invitations i set wedding_slug = candidate, status = 'published', published_at = now(), published_snapshot = snapshot where i.id = target_id and i.owner_id = target_owner;
  if not found then raise no_data_found using message = 'Invitation not found'; end if;
  delete from public.invitation_published_assets where invitation_id = target_id;
  insert into public.invitation_published_assets(owner_id, invitation_id, object_name) select target_owner, target_id, p from unnest(submitted_paths) p;
end
$$;
revoke all on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[]) to service_role;
