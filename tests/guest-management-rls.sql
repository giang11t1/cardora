-- Run only against an empty disposable PostgreSQL database.
\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1)-1]
$$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage to authenticated;
insert into auth.users values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
\ir ../supabase/migrations/20261209000000_invitations_foundation.sql
\ir ../supabase/migrations/20261209010000_guest_management.sql
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.invitations (id, template_id, title, content)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'hy-su', 'A', '{"wedding":{"events":[{"id":"vu-quy","title":"Vu quy"},{"id":"tiec","title":"Tiệc cưới"}]}}');
select public.save_invitation_guest('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null,
  '{"full_name":"Mai Anh","guest_group":"Khác","side":"bride","max_companions":2,"notes":"Riêng tư"}',
  '[{"event_key":"vu-quy","rsvp_status":"confirmed"},{"event_key":"tiec","rsvp_status":"declined"}]');
reset role;
\ir ../supabase/migrations/20261209020000_guest_rsvp_counts.sql
\ir ../supabase/migrations/20261209030000_guest_sources.sql
set local role authenticated;
do $$
begin
  if (select count(*) from public.invitation_guest_events where companion_count = 0) <> 2 then raise exception 'Existing responses not preserved'; end if;
  if (select rsvp_message from public.invitation_guests limit 1) <> '' then raise exception 'Existing guest message default missing'; end if;
  if (select count(*) from public.invitation_guests where source = 'manual' and approval_status = 'approved') <> 1 then raise exception 'Existing guest source or approval not preserved'; end if;
end $$;
do $$
declare guest uuid;
begin
  select id into guest from public.invitation_guests;
  if (select count(*) from public.invitation_guest_events) <> 2 then raise exception 'Missing assignments'; end if;
  perform public.save_invitation_guest('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', guest,
    '{"full_name":"Mai","guest_group":"Khác","side":"bride","max_companions":1,"notes":"private","rsvp_message":"Chúc mừng"}',
    '[{"event_key":"vu-quy","rsvp_status":"declined","companion_count":0},{"event_key":"tiec","rsvp_status":"confirmed","companion_count":1}]');
  set constraints all immediate;
  if (select sum(companion_count) from public.invitation_guest_events) <> 1 then raise exception 'Companion count lost'; end if;
  if (select rsvp_message from public.invitation_guests where id = guest) <> 'Chúc mừng' then raise exception 'Message missing'; end if;
  begin
    perform public.save_invitation_guest('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', guest,
      '{"full_name":"Mai","guest_group":"Khác","side":"bride","max_companions":1,"notes":""}',
      '[{"event_key":"tiec","rsvp_status":"confirmed","companion_count":3}]');
    raise exception 'RPC excess companions accepted';
  exception when raise_exception then if sqlerrm = 'RPC excess companions accepted' then raise; end if; end;
  begin
    update public.invitation_guest_events set companion_count = 2 where guest_id = guest and rsvp_status = 'confirmed';
    raise exception 'Excess companions accepted';
  exception when raise_exception then if sqlerrm = 'Excess companions accepted' then raise; end if; end;
  begin
    update public.invitation_guest_events set companion_count = 1 where guest_id = guest and rsvp_status = 'declined';
    raise exception 'Declined companions accepted';
  exception when raise_exception then if sqlerrm = 'Declined companions accepted' then raise; end if; end;
  begin
    update public.invitation_guests set max_companions = 0 where id = guest;
    raise exception 'Lower maximum accepted';
  exception when raise_exception then if sqlerrm = 'Lower maximum accepted' then raise; end if; end;
  set constraints all deferred;
  if (select count(*) from public.invitation_guest_events where rsvp_status = 'confirmed') <> 1 then raise exception 'Status update failed'; end if;
  begin
    perform public.save_invitation_guest('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', guest,
      '{"full_name":"Should rollback","guest_group":"Khác","side":"bride","max_companions":1,"notes":""}',
      '[{"event_key":"unknown","rsvp_status":"confirmed"}]');
    raise exception 'Unknown event accepted';
  exception when raise_exception then if sqlerrm = 'Unknown event accepted' then raise; end if; end;
  if (select full_name from public.invitation_guests where id = guest) <> 'Mai' then raise exception 'Failed transaction changed guest'; end if;
end $$;
update public.invitations set theme_configuration = '{"weddingEvents":[{"id":"vu-quy","title":"Tên mới"}]}' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
do $$
declare guest uuid;
begin
  select id into guest from public.invitation_guests;
  perform public.save_invitation_guest('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', guest,
    '{"full_name":"Mai","guest_group":"Khác","side":"bride","max_companions":1,"notes":""}',
    '[{"event_key":"vu-quy","rsvp_status":"declined"},{"event_key":"tiec","rsvp_status":"confirmed"}]');
  if (select count(*) from public.invitation_guest_events) <> 2 then raise exception 'Removed event assignment lost'; end if;
  if (select last_title from public.invitation_event_refs where event_key = 'vu-quy') <> 'Tên mới' then raise exception 'Event title was not refreshed'; end if;
end $$;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare changed integer;
begin
  if (select count(*) from public.invitation_guests) <> 0 or (select count(*) from public.invitation_event_refs) <> 0 or (select count(*) from public.invitation_guest_events) <> 0 then raise exception 'Guest data exposed'; end if;
  update public.invitation_guests set full_name = 'Stolen'; get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Guest updated by another user'; end if;
  delete from public.invitation_guests; get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Guest deleted by another user'; end if;
  update public.invitation_guest_events set rsvp_status = 'confirmed'; get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Assignment updated by another user'; end if;
  delete from public.invitation_event_refs; get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Event reference deleted by another user'; end if;
  begin
    insert into public.invitation_guests (invitation_id, full_name, guest_group, side)
      values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Forged', 'Khác', 'bride');
    raise exception 'Cross-owner insert accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_invitation_guest('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null,
      '{"full_name":"Forged","guest_group":"Khác","side":"bride","max_companions":0}', '[]');
    raise exception 'Cross-owner write accepted';
  exception when raise_exception then if sqlerrm = 'Cross-owner write accepted' then raise; end if; end;
end $$;
reset role;
set local role anon;
do $$
begin
  begin
    perform * from public.invitation_guests;
    raise exception 'Anonymous read accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
