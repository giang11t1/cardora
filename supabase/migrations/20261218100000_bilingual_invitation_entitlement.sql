create or replace function public.get_published_invitation(candidate text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare result jsonb;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);
  select case when public.invitation_paid_access(i.id, i.owner_id)
    then jsonb_build_object(
      'template_id', coalesce(i.published_template_id, i.template_id),
      'snapshot', i.published_snapshot,
      'bilingual', exists (
        select 1 from public.invitation_publication_entitlements e
        where e.invitation_id = i.id and e.owner_id = i.owner_id
          and e.source = 'payment' and e.package_id = 'luxury'
          and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
          and exists (
            select 1 from public.payment_orders o
            where o.invitation_id = i.id and o.user_id = i.owner_id
              and o.plan_key = e.package_id and o.status = 'paid'
              and o.fulfillment_status = 'completed' and o.paid_at is not null
              and o.fulfilled_at is not null
          )
      ))
    else jsonb_build_object('status', 'expired') end into result
  from public.invitations i
  where i.wedding_slug = candidate and i.status = 'published'
    and i.published_at is not null and i.published_snapshot is not null limit 1;
  return result;
end
$$;
