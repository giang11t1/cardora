-- Customer administration needs ownership to associate invitation counts.
grant select (owner_id) on table public.invitations to service_role;
