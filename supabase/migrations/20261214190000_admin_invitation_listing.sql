-- Admin listing needs identifiers and dates, not the invitation snapshot.
grant select (template_id, created_at, wedding_slug) on table public.invitations to service_role;
