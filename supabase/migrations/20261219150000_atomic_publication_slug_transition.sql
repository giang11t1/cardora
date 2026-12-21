-- The deferred foreign key makes a consumed reservation inseparable from
-- the exact publication that consumed it, including at transaction commit.
alter table public.invitation_publications
  add constraint invitation_publications_slug_identity_key unique (id, invitation_id, owner_id, slug);
alter table public.pending_publication_operations
  drop constraint pending_publication_operations_status_check,
  add column publication_id uuid,
  add constraint pending_publication_operations_status_check
    check (status in ('reserved', 'expired', 'released', 'consumed')),
  add constraint pending_publication_consumed_publication_check
    check ((status = 'consumed') = (publication_id is not null)),
  add constraint pending_publication_result_unique unique (publication_id),
  add constraint pending_publication_result_fk foreign key (publication_id, invitation_id, owner_id, slug)
    references public.invitation_publications(id, invitation_id, owner_id, slug)
    on delete restrict deferrable initially deferred;

create or replace function public.guard_pending_publication_operation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if row(new.id, new.invitation_id, new.owner_id, new.slug, new.plan_key,
    new.content_snapshot, new.theme_snapshot, new.asset_map, new.created_at, new.expires_at)
    is distinct from row(old.id, old.invitation_id, old.owner_id, old.slug, old.plan_key,
    old.content_snapshot, old.theme_snapshot, old.asset_map, old.created_at, old.expires_at)
    or (old.payment_order_id is not null and new.payment_order_id is distinct from old.payment_order_id)
    or (old.status <> 'reserved' and new.status is distinct from old.status)
    or (old.publication_id is not null and new.publication_id is distinct from old.publication_id) then
    raise exception using errcode = '23514', message = 'Pending publication snapshot and identity are immutable';
  end if;
  return new;
end
$$;

-- Internal primitive for a future paid fulfillment transaction, not an RPC.
-- The caller is responsible for entitlement, asset readiness and order
-- completion; this function only performs the reservation-to-row transition.
create function public.consume_pending_publication_slug(
  p_operation_id uuid, p_owner_id uuid, p_invitation_id uuid, p_publication public.invitation_publications
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  operation public.pending_publication_operations%rowtype;
  payment public.payment_orders%rowtype;
begin
  select * into operation from public.pending_publication_operations
    where id = p_operation_id and owner_id = p_owner_id and invitation_id = p_invitation_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Pending publication not found for owner and invitation';
  end if;
  -- Match prepare_pending_publication and invitation slug writers: invitation,
  -- slug, operation, payment. Re-read all mutable state after taking locks.
  perform 1 from public.invitations where id = p_invitation_id and owner_id = p_owner_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Invitation not found for owner'; end if;
  perform public.lock_wedding_slug(operation.slug);
  select * into operation from public.pending_publication_operations
    where id = p_operation_id and owner_id = p_owner_id and invitation_id = p_invitation_id for update;
  if not found or operation.status <> 'reserved' or operation.expires_at <= clock_timestamp()
    or operation.payment_order_id is null or operation.publication_id is not null then
    raise exception using errcode = '23514', message = 'Reservation is not eligible; reconciliation required';
  end if;
  select * into payment from public.payment_orders where id = operation.payment_order_id for update;
  if not found or payment.user_id is distinct from operation.owner_id
    or payment.invitation_id is distinct from operation.invitation_id
    or payment.wedding_slug is distinct from operation.slug
    or payment.plan_key is distinct from operation.plan_key
    or payment.publication_id is not null or payment.status <> 'paid' or payment.paid_at is null
    or payment.fulfillment_status = 'completed' or payment.provider <> 'payos'
    or payment.provider_payment_link_id is null or payment.currency <> 'VND'
    or not exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type = 'payment.verified')
    or exists (select 1 from public.payment_events e where e.payment_order_id = payment.id
      and e.event_type in ('payment.late', 'payment.reconciliation')) then
    raise exception using errcode = '23514', message = 'Payment is not eligible; reconciliation required';
  end if;
  if p_publication.id is null or p_publication.invitation_id is distinct from operation.invitation_id
    or p_publication.owner_id is distinct from operation.owner_id
    or p_publication.slug is distinct from operation.slug
    or p_publication.legacy is distinct from false or p_publication.status is distinct from 'published' then
    raise exception using errcode = '23514', message = 'Publication does not match reservation';
  end if;
  if exists (select 1 from public.invitations where wedding_slug = operation.slug)
    or exists (select 1 from public.invitation_publications where slug = operation.slug)
    or exists (select 1 from public.payment_preparations p where p.wedding_slug = operation.slug and p.status = 'active'
      and (p.payment_order_id is not null or p.expires_at > clock_timestamp()))
    or exists (select 1 from public.pending_publication_operations o
      where o.slug = operation.slug and o.status = 'reserved' and o.id <> operation.id) then
    raise exception using errcode = '23505', message = 'Slug conflict; reconciliation required';
  end if;
  update public.pending_publication_operations set status = 'consumed', publication_id = p_publication.id
    where id = operation.id;
  insert into public.invitation_publications
    (id, invitation_id, owner_id, slug, bride_name, groom_name, template_id, published_snapshot,
     theme_configuration, asset_paths, status, legacy, published_at, expires_at)
  values
    (p_publication.id, p_publication.invitation_id, p_publication.owner_id, p_publication.slug,
     p_publication.bride_name, p_publication.groom_name, p_publication.template_id, p_publication.published_snapshot,
     p_publication.theme_configuration, p_publication.asset_paths, p_publication.status, p_publication.legacy,
     p_publication.published_at, p_publication.expires_at);
  return p_publication.id;
end
$$;
revoke all on function public.consume_pending_publication_slug(uuid,uuid,uuid,public.invitation_publications)
  from public, anon, authenticated, service_role;
