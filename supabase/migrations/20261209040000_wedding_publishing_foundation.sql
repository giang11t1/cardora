-- Publishing metadata is private until a separately authorized publishing
-- operation and narrowly scoped public reader are in place.
alter table public.invitations
  add column wedding_slug text,
  add column published_at timestamptz;

alter table public.invitations add constraint invitations_wedding_slug_format
  check (wedding_slug is null or (
    char_length(wedding_slug) between 3 and 60
    and wedding_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and wedding_slug not in ('admin', 'api', 'auth', 'editor', 'login', 'logout', 'register', 'settings', 'support', 'templates', 'www')
  ));
create unique index invitations_wedding_slug_unique on public.invitations (wedding_slug) where wedding_slug is not null;
