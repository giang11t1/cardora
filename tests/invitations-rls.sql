-- Run only against an empty, disposable PostgreSQL database as a superuser.
-- These fixtures emulate auth.uid() and the relevant Storage table/policy API.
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
grant select, insert, update, delete on storage.objects to authenticated;
insert into auth.users values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
\ir ../supabase/migrations/20261209000000_invitations_foundation.sql

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.invitations (id, template_id, title, content, local_draft_id)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'hy-su', 'A', '{}', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into storage.objects (bucket_id, name) values
('invitation-assets', '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo.jpg');
do $$
begin
  begin
    insert into public.invitations (template_id, title, content, local_draft_id)
      values ('hy-su', 'Duplicate import', '{}', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
    raise exception 'Duplicate import accepted';
  exception when unique_violation then null; end;
  begin
    update public.invitations set owner_id = '22222222-2222-4222-8222-222222222222';
    raise exception 'Owner change accepted';
  exception when raise_exception then
    if sqlerrm = 'Owner change accepted' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare changed integer;
begin
  if (select count(*) from public.invitations) <> 0 or (select count(*) from storage.objects) <> 0 then
    raise exception 'Another owner can read private data';
  end if;
  update public.invitations set title = 'stolen';
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Another owner can update an invitation'; end if;
  delete from public.invitations;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Another owner can delete an invitation'; end if;
  delete from storage.objects;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Another owner can delete an asset'; end if;
  begin
    insert into public.invitations (owner_id, template_id, title, content)
      values ('11111111-1111-4111-8111-111111111111', 'hy-su', 'forged', '{}');
    raise exception 'Forged owner accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name)
      values ('invitation-assets', '11111111-1111-4111-8111-111111111111/forged/photo.jpg');
    raise exception 'Cross-owner asset accepted';
  exception when insufficient_privilege then null; end;
end $$;
insert into public.invitations (template_id, title, content, local_draft_id)
values ('hy-su', 'B', '{}', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$
begin
  if (select count(*) from public.invitations) <> 1 or (select count(*) from storage.objects) <> 1 then
    raise exception 'Owner cannot access own records';
  end if;
end $$;
reset role;
rollback;
