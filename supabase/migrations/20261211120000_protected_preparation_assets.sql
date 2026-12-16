-- Prepared assets live in a different private bucket with no client policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-preparation-assets', 'payment-preparation-assets', false, 15728640,
  array['image/jpeg', 'image/png', 'image/webp', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4']);

create policy "Deny client access to preparation assets" on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'payment-preparation-assets')
  with check (bucket_id <> 'payment-preparation-assets');

create table public.payment_preparation_asset_batches (
  id uuid primary key,
  user_id uuid not null,
  invitation_id uuid not null,
  asset_map jsonb not null check (jsonb_typeof(asset_map) = 'object' and pg_column_size(asset_map) <= 131072),
  preparation_id uuid unique references public.payment_preparations(id) on delete restrict,
  status text not null default 'copying' check (status in ('copying', 'ready', 'cleanup')),
  created_at timestamptz not null default now(),
  last_cleanup_at timestamptz,
  foreign key (invitation_id, user_id) references public.invitations(id, owner_id) on delete restrict
);
alter table public.payment_preparation_asset_batches enable row level security;
revoke all on public.payment_preparation_asset_batches from public, anon, authenticated, service_role;

create function public.begin_preparation_assets(p_id uuid, p_user_id uuid, p_invitation_id uuid, p_asset_map jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_asset_map) is distinct from 'object' or exists (
    select 1 from jsonb_each(p_asset_map) e
    where jsonb_typeof(e.value) <> 'string'
      or e.value #>> '{}' not like p_id::text || '/' || p_user_id::text || '/' || p_invitation_id::text || '/%'
  ) then raise exception using errcode = '22023', message = 'Invalid protected asset map'; end if;
  insert into public.payment_preparation_asset_batches(id, user_id, invitation_id, asset_map)
    values (p_id, p_user_id, p_invitation_id, p_asset_map);
end
$$;
revoke all on function public.begin_preparation_assets(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.begin_preparation_assets(uuid,uuid,uuid,jsonb) to service_role;

create function public.finalize_preparation_assets(
  p_batch_id uuid, p_user_id uuid, p_invitation_id uuid, p_plan_key text, p_slug text, p_snapshot jsonb
)
returns public.payment_preparations language plpgsql security definer set search_path = '' as $$
declare batch public.payment_preparation_asset_batches%rowtype; prep public.payment_preparations%rowtype;
begin
  select * into batch from public.payment_preparation_asset_batches where id = p_batch_id for update;
  if not found or batch.user_id <> p_user_id or batch.invitation_id <> p_invitation_id
    or batch.status <> 'copying' or batch.created_at <= clock_timestamp() - interval '30 minutes' then
    raise exception using errcode = '23514', message = 'Asset batch cannot be finalized';
  end if;
  if exists (
    select 1 from jsonb_each_text(batch.asset_map) e
    where not exists (select 1 from storage.objects o where o.bucket_id = 'payment-preparation-assets' and o.name = e.value)
  ) then raise exception using errcode = '23514', message = 'Protected assets are incomplete'; end if;
  prep := public.create_payment_preparation(p_user_id, p_invitation_id, p_plan_key, p_slug, p_snapshot, batch.asset_map);
  update public.payment_preparation_asset_batches set status = 'ready', preparation_id = prep.id where id = batch.id;
  return prep;
end
$$;
revoke all on function public.finalize_preparation_assets(uuid,uuid,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.finalize_preparation_assets(uuid,uuid,uuid,text,text,jsonb) to service_role;
revoke execute on function public.create_payment_preparation(uuid,uuid,text,text,jsonb,jsonb) from service_role;

-- Reject older, unprotected preparations as well as incomplete batches.
create function public.guard_preparation_order_assets()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_order_id is distinct from old.payment_order_id and new.payment_order_id is not null
    and not exists (select 1 from public.payment_preparation_asset_batches b
      where b.preparation_id = new.id and b.status = 'ready') then
    raise exception using errcode = '23514', message = 'Preparation assets are not protected';
  end if;
  return new;
end
$$;
revoke all on function public.guard_preparation_order_assets() from public, anon, authenticated;
create trigger payment_preparations_guard_assets before update of payment_order_id on public.payment_preparations
for each row execute function public.guard_preparation_order_assets();

-- Claim is repeatable: a late or interrupted copy can be removed on a later pass.
create function public.claim_preparation_assets_cleanup(p_batch_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare batch public.payment_preparation_asset_batches%rowtype; prep public.payment_preparations%rowtype;
begin
  select * into batch from public.payment_preparation_asset_batches where id = p_batch_id for update;
  if not found then return null; end if;
  if batch.preparation_id is not null then
    select * into prep from public.payment_preparations where id = batch.preparation_id for update;
    if prep.payment_order_id is not null or (prep.status = 'active' and prep.expires_at > clock_timestamp()) then
      return null;
    end if;
    if prep.status = 'active' then
      update public.payment_preparations set status = 'expired', updated_at = now() where id = prep.id;
    end if;
  elsif batch.status = 'copying' and batch.created_at > clock_timestamp() - interval '30 minutes' then
    return null;
  end if;
  update public.payment_preparation_asset_batches set status = 'cleanup', last_cleanup_at = now() where id = batch.id;
  return batch.asset_map;
end
$$;
revoke all on function public.claim_preparation_assets_cleanup(uuid) from public, anon, authenticated;
grant execute on function public.claim_preparation_assets_cleanup(uuid) to service_role;

create function public.list_preparation_assets_for_cleanup(p_limit integer default 100)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select b.id from public.payment_preparation_asset_batches b
  left join public.payment_preparations p on p.id = b.preparation_id
  where (b.preparation_id is null and (b.status = 'cleanup' or b.created_at <= now() - interval '30 minutes'))
     or (b.preparation_id is not null and p.payment_order_id is null
       and (p.status <> 'active' or p.expires_at <= now()))
  order by b.last_cleanup_at asc nulls first, b.created_at limit least(greatest(p_limit, 1), 1000)
$$;
revoke all on function public.list_preparation_assets_for_cleanup(integer) from public, anon, authenticated;
grant execute on function public.list_preparation_assets_for_cleanup(integer) to service_role;
