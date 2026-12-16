-- Preserve existing responses: unknown companion counts start at zero.
alter table public.invitation_guests add column rsvp_message text not null default '' check (char_length(rsvp_message) <= 300);
alter table public.invitation_guest_events add column companion_count integer not null default 0 check (companion_count between 0 and 100);

-- Deferred checks permit a guest and all their assignments to be updated
-- atomically, while also protecting direct owner writes.
create function public.check_guest_companions() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare v_guest_id uuid;
begin
  if tg_table_name = 'invitation_guests' then v_guest_id := new.id; else v_guest_id := new.guest_id; end if;
  perform 1 from public.invitation_guests where id = v_guest_id for update;
  if exists (
    select 1 from public.invitation_guest_events a join public.invitation_guests g on g.id = a.guest_id and g.invitation_id = a.invitation_id
    where g.id = v_guest_id and (a.companion_count > g.max_companions or (a.rsvp_status <> 'confirmed' and a.companion_count <> 0))
  ) then raise exception 'Invalid companion count'; end if;
  return null;
end $$;
create constraint trigger guest_companions_check after insert or update on public.invitation_guests
  deferrable initially deferred for each row execute function public.check_guest_companions();
create constraint trigger guest_event_companions_check after insert or update on public.invitation_guest_events
  deferrable initially deferred for each row execute function public.check_guest_companions();

alter function public.save_invitation_guest(uuid, uuid, jsonb, jsonb) rename to save_invitation_guest_base;
create function public.save_invitation_guest(p_invitation_id uuid, p_guest_id uuid, p_guest jsonb, p_events jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_guest uuid;
  entry jsonb;
  count_value integer;
begin
  v_guest := public.save_invitation_guest_base(p_invitation_id, p_guest_id, p_guest, p_events);
  if p_guest ? 'rsvp_message' then
    update public.invitation_guests set rsvp_message = coalesce(p_guest->>'rsvp_message', '')
      where id = v_guest and invitation_id = p_invitation_id;
  end if;
  for entry in select value from jsonb_array_elements(p_events) loop
    if entry ? 'companion_count' and (jsonb_typeof(entry->'companion_count') <> 'number' or (entry->>'companion_count') !~ '^(0|[1-9][0-9]*)$') then
      raise exception 'Invalid companion count';
    end if;
    count_value := coalesce((entry->>'companion_count')::integer, 0);
    update public.invitation_guest_events a set companion_count = count_value
      from public.invitation_event_refs r
      where a.guest_id = v_guest and a.invitation_id = p_invitation_id
        and r.id = a.event_ref_id and r.invitation_id = p_invitation_id and r.event_key = entry->>'event_key';
  end loop;
  return v_guest;
end $$;
revoke all on function public.save_invitation_guest(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_invitation_guest(uuid, uuid, jsonb, jsonb) to authenticated;
