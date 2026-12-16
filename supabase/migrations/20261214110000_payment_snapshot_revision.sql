-- Lock the invitation through finalization so a newer save cannot race the
-- validated snapshot and protected assets.
create or replace function public.finalize_preparation_assets(
  p_batch_id uuid, p_user_id uuid, p_invitation_id uuid, p_plan_key text, p_slug text, p_snapshot jsonb,
  p_entitlement_version integer
)
returns public.payment_preparations language plpgsql security definer set search_path = '' as $$
declare prep public.payment_preparations%rowtype; revision timestamptz;
begin
  if p_entitlement_version is distinct from 1 then
    raise exception using errcode = '22023', message = 'Unsupported entitlement validation version';
  end if;
  perform 1 from public.payment_preparation_asset_batches where id = p_batch_id for update;
  select updated_at into revision from public.invitations
    where id = p_invitation_id and owner_id = p_user_id for update;
  if not found then raise no_data_found using message = 'Invitation not found'; end if;
  if p_snapshot->>'effective_snapshot_version' is distinct from '1'
    or (p_snapshot->>'updated_at')::timestamptz is distinct from revision then
    raise exception using errcode = '40001', message = 'Invitation revision changed';
  end if;
  prep := public.finalize_preparation_assets(p_batch_id, p_user_id, p_invitation_id, p_plan_key, p_slug, p_snapshot);
  update public.payment_preparations set entitlement_version = p_entitlement_version
    where id = prep.id returning * into prep;
  return prep;
end
$$;

-- Only new, unlinked preparations are checked. Existing orders always resume
-- against their original protected snapshots.
create function public.guard_payment_snapshot_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare revision timestamptz;
begin
  if old.payment_order_id is null and new.payment_order_id is not null
    and old.content_snapshot->>'effective_snapshot_version' = '1' then
    select updated_at into revision from public.invitations
      where id = old.invitation_id and owner_id = old.user_id for update;
    if not found or revision is distinct from (old.content_snapshot->>'updated_at')::timestamptz then
      raise exception using errcode = '23514', message = 'Invitation revision changed';
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.guard_payment_snapshot_revision() from public, anon, authenticated;
create trigger payment_preparations_guard_revision before update of payment_order_id on public.payment_preparations
for each row execute function public.guard_payment_snapshot_revision();

-- Restrict the versioned finalization function to trusted server-side callers.
revoke all on function public.finalize_preparation_assets(
  uuid, uuid, uuid, text, text, jsonb, integer
) from public, anon, authenticated;

grant execute on function public.finalize_preparation_assets(
  uuid, uuid, uuid, text, text, jsonb, integer
) to service_role;
