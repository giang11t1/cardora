-- Private owner-side guest management. Event keys reference the saved editor
-- document; references remain available if an event is subsequently removed.
create table public.invitation_guests (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.invitations(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 150),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 254),
  guest_group text not null check (guest_group in ('Gia đình nhà trai', 'Gia đình nhà gái', 'Bạn bè cô dâu', 'Bạn bè chú rể', 'Đồng nghiệp', 'Khác')),
  side text not null check (side in ('bride', 'groom')),
  max_companions integer not null default 0 check (max_companions between 0 and 100),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (invitation_id, id)
);
create index invitation_guests_invitation_idx on public.invitation_guests(invitation_id, full_name);

create table public.invitation_event_refs (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.invitations(id) on delete cascade,
  event_key text not null check (char_length(event_key) between 1 and 80),
  last_title text not null check (char_length(last_title) between 1 and 150),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (invitation_id, event_key),
  unique (invitation_id, id)
);

create table public.invitation_guest_events (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null,
  guest_id uuid not null,
  event_ref_id uuid not null,
  rsvp_status text not null default 'pending' check (rsvp_status in ('pending', 'confirmed', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (invitation_id, guest_id) references public.invitation_guests(invitation_id, id) on delete cascade,
  foreign key (invitation_id, event_ref_id) references public.invitation_event_refs(invitation_id, id) on delete cascade,
  unique (guest_id, event_ref_id)
);
create index invitation_guest_events_invitation_idx on public.invitation_guest_events(invitation_id, event_ref_id, rsvp_status);
create index invitation_guest_events_guest_idx on public.invitation_guest_events(guest_id);

create function public.guest_management_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id or new.invitation_id is distinct from old.invitation_id or new.created_at is distinct from old.created_at then
    raise exception 'Record identity cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guest_updated before update on public.invitation_guests for each row execute function public.guest_management_updated_at();
create trigger event_ref_updated before update on public.invitation_event_refs for each row execute function public.guest_management_updated_at();
create trigger guest_event_updated before update on public.invitation_guest_events for each row execute function public.guest_management_updated_at();

alter table public.invitation_guests enable row level security;
alter table public.invitation_event_refs enable row level security;
alter table public.invitation_guest_events enable row level security;
revoke all on public.invitation_guests, public.invitation_event_refs, public.invitation_guest_events from public, anon, authenticated;
grant select, insert, update, delete on public.invitation_guests, public.invitation_event_refs, public.invitation_guest_events to authenticated;

create policy "Guest owners" on public.invitation_guests for all to authenticated
  using (exists (select 1 from public.invitations i where i.id = invitation_id and i.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.invitations i where i.id = invitation_id and i.owner_id = (select auth.uid())));
create policy "Event reference owners" on public.invitation_event_refs for all to authenticated
  using (exists (select 1 from public.invitations i where i.id = invitation_id and i.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.invitations i where i.id = invitation_id and i.owner_id = (select auth.uid())));
create policy "Guest assignment owners" on public.invitation_guest_events for all to authenticated
  using (exists (select 1 from public.invitations i where i.id = invitation_id and i.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.invitations i where i.id = invitation_id and i.owner_id = (select auth.uid())));

-- A single transactional write avoids partial guest/assignment updates.
create function public.save_invitation_guest(p_invitation_id uuid, p_guest_id uuid, p_guest jsonb, p_events jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_guest_id uuid := coalesce(p_guest_id, gen_random_uuid());
  saved_events jsonb;
  entry jsonb;
  current_event jsonb;
  ref_id uuid;
  selected_refs uuid[] := '{}';
begin
  select coalesce(i.theme_configuration->'weddingEvents', i.content->'wedding'->'events')
    into saved_events from public.invitations i where i.id = p_invitation_id and i.owner_id = (select auth.uid());
  if not found then raise exception 'Invitation not found'; end if;
  if jsonb_typeof(saved_events) is distinct from 'array' or jsonb_typeof(p_events) is distinct from 'array' then raise exception 'Invalid events'; end if;
  if p_guest_id is null then
    insert into public.invitation_guests(id, invitation_id, full_name, phone, email, guest_group, side, max_companions, notes)
    values (v_guest_id, p_invitation_id, p_guest->>'full_name', nullif(p_guest->>'phone', ''), nullif(p_guest->>'email', ''), p_guest->>'guest_group', p_guest->>'side', (p_guest->>'max_companions')::integer, coalesce(p_guest->>'notes', ''));
  else
    update public.invitation_guests set full_name = p_guest->>'full_name', phone = nullif(p_guest->>'phone', ''), email = nullif(p_guest->>'email', ''), guest_group = p_guest->>'guest_group', side = p_guest->>'side', max_companions = (p_guest->>'max_companions')::integer, notes = coalesce(p_guest->>'notes', '')
    where id = v_guest_id and invitation_id = p_invitation_id;
    if not found then raise exception 'Guest not found'; end if;
  end if;
  for entry in select value from jsonb_array_elements(p_events) loop
    select value into current_event from jsonb_array_elements(saved_events) where value->>'id' = entry->>'event_key' limit 1;
    if current_event is not null then
      insert into public.invitation_event_refs(invitation_id, event_key, last_title)
        values (p_invitation_id, entry->>'event_key', current_event->>'title')
        on conflict (invitation_id, event_key) do update set last_title = excluded.last_title
        returning id into ref_id;
    else
      select r.id into ref_id from public.invitation_event_refs r
        join public.invitation_guest_events a on a.event_ref_id = r.id and a.invitation_id = r.invitation_id
        where r.invitation_id = p_invitation_id and r.event_key = entry->>'event_key' and a.guest_id = v_guest_id;
      if ref_id is null then raise exception 'Event not found'; end if;
    end if;
    if ref_id = any(selected_refs) then raise exception 'Duplicate event'; end if;
    selected_refs := array_append(selected_refs, ref_id);
    insert into public.invitation_guest_events(invitation_id, guest_id, event_ref_id, rsvp_status)
      values (p_invitation_id, v_guest_id, ref_id, entry->>'rsvp_status')
      on conflict (guest_id, event_ref_id) do update set rsvp_status = excluded.rsvp_status;
    current_event := null;
    ref_id := null;
  end loop;
  delete from public.invitation_guest_events a where a.invitation_id = p_invitation_id and a.guest_id = v_guest_id and not (a.event_ref_id = any(selected_refs));
  return v_guest_id;
end $$;
revoke all on function public.save_invitation_guest(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_invitation_guest(uuid, uuid, jsonb, jsonb) to authenticated;
