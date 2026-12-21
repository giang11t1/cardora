create or replace function public.get_published_invitation(candidate text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  publication public.invitation_publications%rowtype;
  has_valid_entitlement boolean;
  is_bilingual boolean;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);

  if candidate is null or candidate !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return null;
  end if;

  select * into publication
  from public.invitation_publications
  where slug = candidate;

  if not found or publication.status <> 'published' then
    return null;
  end if;

  if publication.legacy then
    if not public.invitation_paid_access(publication.invitation_id, publication.owner_id) then
      return jsonb_build_object('status', 'expired', 'publication_id', publication.id, 'legacy', true);
    end if;

    select exists (
      select 1
      from public.invitation_publication_entitlements e
      join public.payment_orders o on o.invitation_id = e.invitation_id
        and o.user_id = e.owner_id and o.wedding_slug = publication.slug
        and o.plan_key = e.package_id and o.status = 'paid'
        and o.fulfillment_status = 'completed' and o.paid_at is not null
        and o.fulfilled_at is not null
      where e.invitation_id = publication.invitation_id
        and e.owner_id = publication.owner_id and e.publication_id is null
        and e.source = 'payment' and e.package_id = 'luxury'
        and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
    ) into is_bilingual;

    return jsonb_build_object(
      'publication_id', publication.id,
      'legacy', true,
      'template_id', publication.template_id,
      'snapshot', publication.published_snapshot,
      'bilingual', is_bilingual
    );
  end if;

  select exists (
    select 1
    from public.invitation_publication_entitlements e
    join public.payment_orders o on o.publication_id = publication.id
      and o.invitation_id = publication.invitation_id and o.user_id = publication.owner_id
      and o.wedding_slug = publication.slug and o.plan_key = e.package_id
      and o.status = 'paid' and o.fulfillment_status = 'completed'
      and o.paid_at is not null and o.fulfilled_at is not null
    where e.publication_id = publication.id
      and e.invitation_id = publication.invitation_id and e.owner_id = publication.owner_id
      and e.source = 'payment'
      and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
      and (publication.expires_at is null or publication.expires_at > clock_timestamp())
  ) into has_valid_entitlement;

  if not has_valid_entitlement then
    if (publication.expires_at is not null and publication.expires_at <= clock_timestamp())
      or exists (
      select 1 from public.invitation_publication_entitlements e
      where e.publication_id = publication.id and e.invitation_id = publication.invitation_id
        and e.owner_id = publication.owner_id and e.source = 'payment'
        and not public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
    ) then
      return jsonb_build_object('status', 'expired', 'publication_id', publication.id, 'legacy', false);
    end if;
    return null;
  end if;

  select publication.published_snapshot @> '{"bilingual":true}'::jsonb
    and exists (
      select 1 from public.invitation_publication_entitlements e
      where e.publication_id = publication.id and e.invitation_id = publication.invitation_id
        and e.owner_id = publication.owner_id and e.source = 'payment'
        and e.package_id = 'luxury'
        and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
    )
    into is_bilingual;

  return jsonb_build_object(
    'publication_id', publication.id,
    'legacy', false,
    'template_id', publication.template_id,
    'snapshot', publication.published_snapshot,
    'bilingual', coalesce(is_bilingual, false)
  );
end
$$;
revoke all on function public.get_published_invitation(text) from public;
grant execute on function public.get_published_invitation(text) to anon, authenticated;

create function public.is_publication_public_asset(target_publication uuid, object_name text)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select case
    when target_publication is null
      or object_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp3|wav|ogg|m4a)$'
    then false
    else exists (
      select 1
      from public.invitation_publications p
      where p.id = target_publication and p.status = 'published'
        and object_name = any(p.asset_paths)
        and p.owner_id::text = split_part(object_name, '/', 1)
        and p.invitation_id::text = split_part(object_name, '/', 2)
        and case when p.legacy then
          public.invitation_paid_access(p.invitation_id, p.owner_id)
        else
          public.publication_paid_access(p.id, p.owner_id)
          and (p.expires_at is null or p.expires_at > clock_timestamp())
          and exists (
            select 1 from public.payment_orders o
            join public.invitation_publication_entitlements e on e.publication_id = p.id
              and e.invitation_id = p.invitation_id and e.owner_id = p.owner_id
              and e.source = 'payment' and e.package_id = o.plan_key
            where o.publication_id = p.id and o.invitation_id = p.invitation_id
              and o.user_id = p.owner_id and o.wedding_slug = p.slug
              and o.status = 'paid' and o.fulfillment_status = 'completed'
              and o.paid_at is not null and o.fulfilled_at is not null
              and public.paid_entitlement_unexpired(e.status, e.expires_at, clock_timestamp())
          )
        end
    )
  end
$$;
revoke all on function public.is_publication_public_asset(uuid, text) from public;
grant execute on function public.is_publication_public_asset(uuid, text) to anon, authenticated;
