-- Payment administration needs the invitation title, not its private content.
grant select (title) on table public.invitations to service_role;
