-- Initialize the required attempts value on first use. Keep every request in a
-- window serialized by PostgreSQL's unique-key conflict update.
create or replace function public.consume_invitation_rsvp_rate_limit(p_client_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_count integer;
begin
  if p_client_key !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid rate limit key';
  end if;

  delete from public.invitation_rsvp_rate_limits
  where window_started_at < pg_catalog.now() - interval '1 day';

  insert into public.invitation_rsvp_rate_limits (client_key, window_started_at, attempts)
  values (p_client_key, pg_catalog.now(), 1)
  on conflict (client_key) do update set
    window_started_at = case
      when pg_catalog.now() - public.invitation_rsvp_rate_limits.window_started_at >= interval '1 minute'
        then pg_catalog.now()
      else public.invitation_rsvp_rate_limits.window_started_at
    end,
    attempts = case
      when pg_catalog.now() - public.invitation_rsvp_rate_limits.window_started_at >= interval '1 minute'
        then 1
      else least(public.invitation_rsvp_rate_limits.attempts + 1, 11)
    end
  returning attempts into attempt_count;

  return attempt_count <= 10;
end;
$$;

revoke all on function public.consume_invitation_rsvp_rate_limit(text)
  from public, anon, authenticated;
grant execute on function public.consume_invitation_rsvp_rate_limit(text)
  to service_role;
