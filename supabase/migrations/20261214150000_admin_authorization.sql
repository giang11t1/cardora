create table public.cardora_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);

alter table public.cardora_admins enable row level security;
revoke all on public.cardora_admins from public, anon, authenticated, service_role;

create function public.is_cardora_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.cardora_admins where user_id = (select auth.uid()))
$$;
revoke all on function public.is_cardora_admin() from public, anon, service_role;
grant execute on function public.is_cardora_admin() to authenticated;
