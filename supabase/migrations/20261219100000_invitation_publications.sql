-- Phase 1 retains the legacy publication columns and public APIs.
create table public.invitation_publications (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null,
  owner_id uuid not null,
  slug text not null unique check (
    char_length(slug) between 3 and 60 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and slug not in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www')
  ),
  bride_name text,
  groom_name text,
  template_id text not null,
  published_snapshot jsonb not null check (jsonb_typeof(published_snapshot) = 'object'),
  theme_configuration jsonb not null check (jsonb_typeof(theme_configuration) = 'object'),
  asset_paths text[] not null default '{}',
  status text not null check (status in ('published','unpublished')),
  legacy boolean not null default false,
  created_at timestamptz not null default now(),
  published_at timestamptz not null,
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (id, invitation_id, owner_id),
  unique (id, invitation_id),
  foreign key (invitation_id, owner_id) references public.invitations(id, owner_id) on delete cascade
);
create unique index invitation_publications_one_legacy_idx on public.invitation_publications(invitation_id) where legacy;
create index invitation_publications_owner_idx on public.invitation_publications(owner_id, created_at desc);
create index invitation_publications_invitation_idx on public.invitation_publications(invitation_id, created_at desc);

alter table public.invitation_publications enable row level security;
revoke all on public.invitation_publications from public, anon, authenticated;
grant select on public.invitation_publications to authenticated;
grant all on public.invitation_publications to service_role;
create policy "Owners can read publications" on public.invitation_publications for select to authenticated
  using (owner_id = (select auth.uid()));

-- Abort rather than silently discard a malformed legacy publication.
do $$
begin
  if exists (select 1 from public.invitations where status = 'published'
    and (wedding_slug is null or published_at is null or published_snapshot is null
      or jsonb_typeof(published_snapshot) <> 'object'
      or jsonb_typeof(published_snapshot->'theme_configuration') is distinct from 'object')) then
    raise exception 'Published invitation requires manual repair before publication migration';
  end if;
end
$$;

insert into public.invitation_publications (
  invitation_id, owner_id, slug, bride_name, groom_name, template_id, published_snapshot,
  theme_configuration, asset_paths, status, legacy, created_at, published_at, updated_at, expires_at
)
select i.id, i.owner_id, i.wedding_slug,
  i.published_snapshot#>>'{content,wedding,couple,bride,name}',
  i.published_snapshot#>>'{content,wedding,couple,groom,name}',
  coalesce(i.published_template_id, i.template_id), i.published_snapshot,
  i.published_snapshot->'theme_configuration',
  array(select distinct a.object_name from public.invitation_published_assets a
    where a.invitation_id = i.id and a.owner_id = i.owner_id order by a.object_name),
  'published', true, i.published_at, i.published_at, i.updated_at, e.expires_at
from public.invitations i
left join public.invitation_publication_entitlements e
  on e.invitation_id = i.id and e.owner_id = i.owner_id and e.source = 'payment'
where i.status = 'published';

alter table public.invitation_publication_entitlements add column publication_id uuid;
alter table public.invitation_publication_entitlements add constraint invitation_entitlement_publication_fk
  foreign key (publication_id, invitation_id, owner_id)
  references public.invitation_publications(id, invitation_id, owner_id) on delete set null (publication_id);
update public.invitation_publication_entitlements e set publication_id = p.id
from public.invitation_publications p
where p.invitation_id = e.invitation_id and p.owner_id = e.owner_id and p.legacy;
create index invitation_entitlement_publication_idx on public.invitation_publication_entitlements(publication_id);

alter table public.payment_orders add column publication_id uuid;
alter table public.payment_orders add constraint payment_orders_publication_fk
  foreign key (publication_id, invitation_id, user_id)
  references public.invitation_publications(id, invitation_id, owner_id) on delete restrict;
-- Historical orders are all attached to the existing publication, including
-- pending orders; no historical payment can be reused as a new purchase.
update public.payment_orders o set publication_id = p.id
from public.invitation_publications p
where p.invitation_id = o.invitation_id and p.owner_id = o.user_id and p.legacy;
create index payment_orders_publication_idx on public.payment_orders(publication_id);

alter table public.invitation_rsvps add column publication_id uuid;
alter table public.invitation_rsvps add constraint invitation_rsvps_publication_fk
  foreign key (publication_id, invitation_id)
  references public.invitation_publications(id, invitation_id) on delete cascade;
update public.invitation_rsvps r set publication_id = p.id
from public.invitation_publications p where p.invitation_id = r.invitation_id and p.legacy;
create index invitation_rsvps_publication_idx on public.invitation_rsvps(publication_id, submitted_at desc);

-- There is no persisted guestbook in the legacy schema. This table is private
-- until a publication-scoped submission API is introduced.
create table public.invitation_guestbook_entries (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.invitation_publications(id) on delete cascade,
  author_name text not null check (char_length(btrim(author_name)) between 1 and 150),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index invitation_guestbook_publication_idx on public.invitation_guestbook_entries(publication_id, created_at desc);
alter table public.invitation_guestbook_entries enable row level security;
revoke all on public.invitation_guestbook_entries from public, anon, authenticated;
grant select on public.invitation_guestbook_entries to authenticated;
grant all on public.invitation_guestbook_entries to service_role;
create policy "Owners can read publication guestbook" on public.invitation_guestbook_entries
  for select to authenticated using (exists (
    select 1 from public.invitation_publications p where p.id = publication_id and p.owner_id = (select auth.uid())
  ));

-- Legacy writers still address invitation IDs. Attach their new responses and
-- entitlements to the matching legacy publication without changing the APIs.
create function public.link_legacy_publication() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.publication_id is null then
    select p.id into new.publication_id from public.invitation_publications p
      where p.invitation_id = new.invitation_id and p.legacy;
  end if;
  return new;
end
$$;
revoke all on function public.link_legacy_publication() from public, anon, authenticated;
create trigger rsvp_link_legacy_publication before insert on public.invitation_rsvps
  for each row execute function public.link_legacy_publication();
create trigger entitlement_link_legacy_publication before insert on public.invitation_publication_entitlements
  for each row execute function public.link_legacy_publication();

-- Synchronize only the designated legacy publication when existing APIs
-- publish or republish. New independent publications are never touched.
create function public.sync_legacy_publication() returns trigger
language plpgsql security definer set search_path = '' as $$
declare legacy_id uuid; expiration timestamptz;
begin
  select id into legacy_id from public.invitation_publications where invitation_id = new.id and legacy;
  if new.status <> 'published' or new.wedding_slug is null or new.published_at is null or new.published_snapshot is null then
    if legacy_id is not null then
      update public.invitation_publications set status = 'unpublished', updated_at = clock_timestamp() where id = legacy_id;
    end if;
    return new;
  end if;
  perform public.lock_wedding_slug(new.wedding_slug);
  select expires_at into expiration from public.invitation_publication_entitlements
    where invitation_id = new.id and owner_id = new.owner_id and source = 'payment';
  if legacy_id is null then
    insert into public.invitation_publications(invitation_id, owner_id, slug, bride_name, groom_name, template_id,
      published_snapshot, theme_configuration, asset_paths, status, legacy, published_at, expires_at)
    values (new.id, new.owner_id, new.wedding_slug,
      new.published_snapshot#>>'{content,wedding,couple,bride,name}', new.published_snapshot#>>'{content,wedding,couple,groom,name}',
      coalesce(new.published_template_id, new.template_id), new.published_snapshot,
      new.published_snapshot->'theme_configuration',
      array(select distinct p from public.snapshot_storage_paths(new.published_snapshot) p order by p),
      'published', true, new.published_at, expiration)
    returning id into legacy_id;
  else
    update public.invitation_publications set slug = new.wedding_slug,
      bride_name = new.published_snapshot#>>'{content,wedding,couple,bride,name}',
      groom_name = new.published_snapshot#>>'{content,wedding,couple,groom,name}',
      template_id = coalesce(new.published_template_id, new.template_id),
      published_snapshot = new.published_snapshot, theme_configuration = new.published_snapshot->'theme_configuration',
      asset_paths = array(select distinct p from public.snapshot_storage_paths(new.published_snapshot) p order by p),
      status = 'published', published_at = new.published_at, updated_at = clock_timestamp(), expires_at = expiration
    where id = legacy_id;
  end if;
  update public.invitation_publication_entitlements set publication_id = legacy_id
    where invitation_id = new.id and owner_id = new.owner_id and publication_id is null;
  update public.payment_orders set publication_id = legacy_id
    where invitation_id = new.id and user_id = new.owner_id and publication_id is null and wedding_slug = new.wedding_slug;
  return new;
end
$$;
revoke all on function public.sync_legacy_publication() from public, anon, authenticated;
create trigger invitations_sync_legacy_publication after insert or update of status, wedding_slug, published_snapshot, published_at, published_template_id
  on public.invitations for each row execute function public.sync_legacy_publication();

create function public.sync_legacy_publication_expiration() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'payment' and new.publication_id is not null then
    update public.invitation_publications set expires_at = new.expires_at, updated_at = clock_timestamp()
      where id = new.publication_id and legacy;
  end if;
  return new;
end
$$;
revoke all on function public.sync_legacy_publication_expiration() from public, anon, authenticated;
create trigger entitlement_sync_legacy_expiration after insert or update of expires_at, publication_id
  on public.invitation_publication_entitlements for each row execute function public.sync_legacy_publication_expiration();
