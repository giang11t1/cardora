-- Phase 2 foundation. Published records are owner-only until a separate
-- publishing feature defines an explicit public access policy.
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  template_id text not null check (char_length(template_id) between 1 and 100),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  theme_configuration jsonb not null default '{}'::jsonb check (jsonb_typeof(theme_configuration) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'published')),
  thumbnail text check (thumbnail is null or (char_length(thumbnail) <= 2048 and thumbnail !~* '^(blob|data):')),
  local_draft_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, local_draft_id)
);

create index invitations_owner_updated_idx on public.invitations (owner_id, updated_at desc);

create function public.invitation_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Invitation identity and creation time cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger invitations_set_updated_at
before update on public.invitations
for each row execute function public.invitation_set_updated_at();

alter table public.invitations enable row level security;
revoke all on public.invitations from public, anon, authenticated;
grant select, insert, update, delete on public.invitations to authenticated;

create policy "Owners can read invitations" on public.invitations
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can create invitations" on public.invitations
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Owners can update invitations" on public.invitations
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "Owners can delete invitations" on public.invitations
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Private assets use <owner UUID>/<invitation UUID>/<asset name>.
-- Audio is included because uploaded music is currently stored in IndexedDB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invitation-assets', 'invitation-assets', false, 15728640,
  array['image/jpeg', 'image/png', 'image/webp', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4']
);

create policy "Owners can read invitation assets" on storage.objects
  for select to authenticated using (
    bucket_id = 'invitation-assets' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "Owners can upload invitation assets" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'invitation-assets' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "Owners can update invitation assets" on storage.objects
  for update to authenticated using (
    bucket_id = 'invitation-assets' and (storage.foldername(name))[1] = (select auth.uid())::text
  ) with check (
    bucket_id = 'invitation-assets' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "Owners can delete invitation assets" on storage.objects
  for delete to authenticated using (
    bucket_id = 'invitation-assets' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
