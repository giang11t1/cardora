-- A verified paid order keeps its reserved slug after checkout expiry.
-- Permit fulfillment after the reservation deadline; all payment, identity,
-- reconciliation, asset and idempotency checks remain unchanged.
create or replace function public.pending_publication_assets_ready_before_identity(p_operation uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pending_publication_operations op
    where op.id = p_operation and op.owner_id = p_owner and op.status = 'reserved'
      and op.assets_protected_at is not null
      and (op.expires_at > now() or exists (
        select 1 from public.payment_orders payment
        where payment.id = op.payment_order_id and payment.user_id = op.owner_id
          and payment.invitation_id = op.invitation_id and payment.wedding_slug = op.slug
          and payment.plan_key = op.plan_key and payment.status = 'paid' and payment.paid_at is not null
          and exists (select 1 from public.payment_events e where e.payment_order_id = payment.id and e.event_type = 'payment.verified')
          and not exists (select 1 from public.payment_events e where e.payment_order_id = payment.id
            and e.event_type in ('payment.late', 'payment.reconciliation'))
      ))
      and not exists (
        select distinct value from jsonb_each_text(op.asset_map)
        except select object_name from public.pending_publication_assets where operation_id = op.id
      )
      and not exists (
        select object_name from public.pending_publication_assets where operation_id = op.id
        except select distinct value from jsonb_each_text(op.asset_map)
      )
      and not exists (
        select 1 from public.pending_publication_assets a
        where a.operation_id = op.id and (
          a.object_name !~ ('^' || op.owner_id::text || '/' || op.invitation_id::text ||
            '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
          or not exists (select 1 from storage.objects o where o.bucket_id = 'invitation-assets' and o.name = a.object_name)
        )
      )
  )
$$;
revoke all on function public.pending_publication_assets_ready_before_identity(uuid,uuid)
  from public, anon, authenticated, service_role;

create or replace function public.fulfill_pending_paid_publication(
  p_operation_id uuid,
  p_order_id uuid,
  p_snapshot jsonb,
  p_asset_paths text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  operation public.pending_publication_operations%rowtype;
  payment public.payment_orders%rowtype;
  invitation public.invitations%rowtype;
  publication public.invitation_publications%rowtype;
  expires_at timestamptz;
  duration interval;
  expected_amount integer;
  expected_paths text[];
  submitted_paths text[];
  outcome jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Paid publication fulfillment requires the trusted server';
  end if;
  if p_operation_id is null or p_order_id is null or p_snapshot is null or p_asset_paths is null then
    raise exception using errcode = '22023', message = 'Fulfillment inputs are required';
  end if;

  select * into operation from public.pending_publication_operations where id = p_operation_id;
  if not found then raise no_data_found using message = 'Pending publication operation not found'; end if;
  select * into invitation from public.invitations
    where id = operation.invitation_id and owner_id = operation.owner_id for update;
  if not found then raise no_data_found using message = 'Source invitation not found'; end if;
  perform public.lock_wedding_slug(operation.slug);
  select * into operation from public.pending_publication_operations where id = p_operation_id for update;
  if not found then raise no_data_found using message = 'Pending publication operation not found'; end if;
  if operation.payment_order_id is distinct from p_order_id then
    raise exception using errcode = '23514', message = 'Payment is not attached to this publication operation';
  end if;
  select * into payment from public.payment_orders where id = p_order_id for update;
  if not found then raise no_data_found using message = 'Payment order not found'; end if;

  if operation.status = 'consumed' and payment.fulfillment_status = 'completed'
    and payment.publication_id = operation.publication_id then
    return jsonb_build_object(
      'status', 'fulfilled', 'publication_id', operation.publication_id,
      'slug', operation.slug, 'payment_order_id', payment.id, 'replayed', true
    );
  end if;
  if operation.status <> 'reserved'
    or operation.publication_id is not null
    or payment.user_id is distinct from operation.owner_id
    or payment.invitation_id is distinct from operation.invitation_id
    or payment.plan_key is distinct from operation.plan_key
    or payment.wedding_slug is distinct from operation.slug
    or payment.publication_id is not null
    or payment.upgrade_from_plan is not null
    or payment.status <> 'paid' or payment.paid_at is null
    or payment.fulfillment_status = 'completed'
    or payment.provider <> 'payos' or payment.provider_payment_link_id is null
    or payment.currency <> 'VND'
    or not exists (select 1 from public.payment_events e
      where e.payment_order_id = payment.id and e.event_type = 'payment.verified')
    or exists (select 1 from public.payment_events e
      where e.payment_order_id = payment.id and e.event_type in ('payment.late', 'payment.reconciliation'))
    or exists (select 1 from public.payment_fulfillment_attempts a
      where a.payment_order_id = payment.id and a.status = 'processing')
    or operation.content_snapshot->>'id' is distinct from operation.invitation_id::text
    or operation.content_snapshot->>'owner_id' is distinct from operation.owner_id::text
    or operation.content_snapshot->>'template_id' is null
    or jsonb_typeof(operation.content_snapshot->'content') is distinct from 'object'
    or jsonb_typeof(operation.theme_snapshot) is distinct from 'object'
    or operation.content_snapshot->'theme_configuration' is distinct from operation.theme_snapshot
    or p_snapshot->>'version' is distinct from '1'
    or p_snapshot->>'title' is distinct from operation.content_snapshot->>'title'
    or jsonb_typeof(p_snapshot->'content') is distinct from 'object'
    or jsonb_typeof(p_snapshot->'theme_configuration') is distinct from 'object'
    or p_snapshot #>> '{content,wedding,couple,bride,name}'
      is distinct from operation.content_snapshot #>> '{content,wedding,couple,bride,name}'
    or p_snapshot #>> '{content,wedding,couple,groom,name}'
      is distinct from operation.content_snapshot #>> '{content,wedding,couple,groom,name}'
    or not public.pending_publication_assets_ready(operation.id, operation.owner_id) then
    raise exception using errcode = '23514', message = 'Payment or publication operation is not eligible for fulfillment';
  end if;

  expected_amount := case operation.plan_key
    when 'basic' then 129000
    when 'premium' then 249000
    when 'luxury' then 349000
  end;
  if expected_amount is null or payment.amount is distinct from expected_amount then
    raise exception using errcode = '23514', message = 'Payment amount does not match the authorized plan price';
  end if;

  select coalesce(array_agg(distinct value order by value), array[]::text[])
    into expected_paths from jsonb_each_text(operation.asset_map);
  select coalesce(array_agg(distinct path order by path), array[]::text[])
    into submitted_paths from unnest(p_asset_paths) path;
  if expected_paths is distinct from submitted_paths
    or expected_paths is distinct from array(
      select distinct path from public.snapshot_storage_paths(p_snapshot) path order by path
    )
    or p_snapshot->'theme_configuration' is null then
    raise exception using errcode = '23514', message = 'Published snapshot assets do not match the pending operation';
  end if;

  duration := case operation.plan_key
    when 'basic' then interval '90 days'
    when 'premium' then interval '365 days'
    when 'luxury' then interval '3 years'
  end;
  expires_at := clock_timestamp() + duration;
  publication.id := gen_random_uuid();
  publication.invitation_id := operation.invitation_id;
  publication.owner_id := operation.owner_id;
  publication.slug := operation.slug;
  publication.bride_name := p_snapshot #>> '{content,wedding,couple,bride,name}';
  publication.groom_name := p_snapshot #>> '{content,wedding,couple,groom,name}';
  publication.template_id := operation.content_snapshot->>'template_id';
  publication.published_snapshot := p_snapshot;
  publication.theme_configuration := p_snapshot->'theme_configuration';
  publication.asset_paths := expected_paths;
  publication.status := 'published';
  publication.legacy := false;
  publication.published_at := clock_timestamp();
  publication.updated_at := clock_timestamp();
  publication.expires_at := expires_at;

  perform public.consume_pending_publication_slug(
    operation.id, operation.owner_id, operation.invitation_id, publication
  );
  insert into public.invitation_publication_entitlements(
    publication_id, owner_id, invitation_id, source, package_id, status, expires_at
  ) values (
    publication.id, operation.owner_id, operation.invitation_id, 'payment',
    operation.plan_key, 'active', expires_at
  );
  insert into public.payment_fulfillment_attempts(
    payment_order_id, status, lease_expires_at, finished_at
  ) values (
    payment.id, 'completed', clock_timestamp(), clock_timestamp()
  );
  outcome := jsonb_build_object(
    'status', 'fulfilled', 'publication_id', publication.id,
    'slug', operation.slug, 'payment_order_id', payment.id,
    'plan', operation.plan_key, 'expires_at', expires_at
  );
  update public.payment_orders set publication_id = publication.id,
    fulfillment_status = 'completed', fulfilled_at = clock_timestamp()
    where id = payment.id;
  return outcome || jsonb_build_object('replayed', false);
end
$$;
revoke all on function public.fulfill_pending_paid_publication(uuid,uuid,jsonb,text[])
  from public, anon, authenticated;
grant execute on function public.fulfill_pending_paid_publication(uuid,uuid,jsonb,text[])
  to service_role;
-- completion; this function only performs the reservation-to-row transition.
create or replace function public.consume_pending_publication_slug(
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
  if not found or operation.status <> 'reserved'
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
