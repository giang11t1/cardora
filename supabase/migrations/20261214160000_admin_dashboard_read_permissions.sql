-- Minimal read permissions for admin dashboard publication counts.
grant select (id, status, published_at)
on table public.invitations
to service_role;
