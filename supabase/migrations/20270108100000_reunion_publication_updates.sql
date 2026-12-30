-- Keep the partner authorization wrapper; update only its snapshot validator.
create or replace function public.update_invitation_publication_snapshot_before_partner_guard(
  p_publication_id uuid,
  p_invitation_id uuid,
  p_owner_id uuid,
  p_expected_updated_at timestamptz,
  p_snapshot jsonb,
  p_required_plan text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  publication public.invitation_publications%rowtype;
  entitlement public.invitation_publication_entitlements%rowtype;
  expected_paths text[];
  path text;
  plan_order text[] := array['basic', 'premium', 'luxury'];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Publication updates require the trusted server';
  end if;
  if p_publication_id is null or p_invitation_id is null or p_owner_id is null
    or p_expected_updated_at is null or p_snapshot is null
    or p_required_plan is null or p_required_plan not in ('basic', 'premium', 'luxury') then
    raise exception using errcode = '22023', message = 'Publication update inputs are invalid';
  end if;

  select * into publication from public.invitation_publications p
    where p.id = p_publication_id and p.invitation_id = p_invitation_id and p.owner_id = p_owner_id
    for update;
  if not found then raise no_data_found using message = 'Publication not found for invitation owner'; end if;
  if publication.legacy or publication.status <> 'published' then
    raise exception using errcode = '23514', message = 'This publication cannot be updated through the independent publication API';
  end if;
  if publication.updated_at is distinct from p_expected_updated_at then
    raise exception using errcode = '40001', message = 'Publication changed since it was read';
  end if;

  select * into entitlement from public.invitation_publication_entitlements e
    where e.publication_id = publication.id and e.invitation_id = publication.invitation_id
      and e.owner_id = publication.owner_id and e.source = 'payment'
    for update;
  if not found or not public.paid_entitlement_unexpired(entitlement.status, entitlement.expires_at, clock_timestamp())
    or entitlement.package_id not in ('basic', 'premium', 'luxury') then
    raise exception using errcode = '42501', message = 'Publication entitlement is expired or unavailable';
  end if;
  if array_position(plan_order, p_required_plan) > array_position(plan_order, entitlement.package_id) then
    raise exception using errcode = '23514', message = 'Publication update requires a higher plan';
  end if;

  if jsonb_typeof(p_snapshot) is distinct from 'object'
    or p_snapshot->>'version' is distinct from '1'
    or jsonb_typeof(p_snapshot->'content') is distinct from 'object'
    or (case when publication.template_id = 'the-reunion' then
      jsonb_typeof(p_snapshot->'content'->'reunion') is distinct from 'object'
        or (p_snapshot->'content') ? 'wedding'
      else jsonb_typeof(p_snapshot->'content'->'wedding') is distinct from 'object'
        or (p_snapshot->'content') ? 'reunion'
      end)
    or jsonb_typeof(p_snapshot->'theme_configuration') is distinct from 'object'
    or jsonb_typeof(p_snapshot->'title') is distinct from 'string'
    or p_snapshot->>'title' is distinct from btrim(p_snapshot->>'title')
    or coalesce(p_snapshot->>'title', '') = ''
    or coalesce(publication.published_snapshot @> '{"bilingual":true}'::jsonb, false)
      is distinct from coalesce(p_snapshot @> '{"bilingual":true}'::jsonb, false)
    or (coalesce(p_snapshot @> '{"bilingual":true}'::jsonb, false) and entitlement.package_id <> 'luxury') then
    raise exception using errcode = '23514', message = 'Publication snapshot is invalid for its entitlement';
  end if;

  select coalesce(array_agg(distinct stored_path order by stored_path), array[]::text[])
    into expected_paths from public.snapshot_storage_paths(p_snapshot) stored_path;
  if exists (
    select 1 from public.pending_snapshot_asset_keys(
      jsonb_build_array(p_snapshot->'content', p_snapshot->'theme_configuration')
    ) key
  ) then
    raise exception using errcode = '23514', message = 'Unresolved local asset references are not accepted';
  end if;

  for path in select unnest(expected_paths) order by 1 loop
    perform public.lock_invitation_asset('invitation-assets', path);
    if exists (select 1 from public.invitation_asset_deletion_claims c
      where c.bucket_id = 'invitation-assets' and c.object_name = path) then
      raise exception using errcode = '23514', message = 'An asset is claimed for deletion';
    end if;
    if path !~ ('^' || p_owner_id::text || '/' || p_invitation_id::text ||
      '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$')
      or not exists (
        select 1
        from public.invitation_asset_identities a
        join storage.objects o on o.id = a.object_id and o.bucket_id = a.bucket_id
          and o.name = a.object_name and o.owner_id = a.owner_id::text
        where a.owner_id = p_owner_id and a.invitation_id = p_invitation_id
          and a.bucket_id = 'invitation-assets' and a.object_name = path
          and a.status = 'ready' and a.object_id is not null and a.verified_at is not null
          and a.verified_size is not null and a.verified_sha256 is not null
          and o.metadata->>'size' = a.verified_size::text
      ) then
      raise exception using errcode = '23514', message = 'Publication asset is unresolved or unverified';
    end if;
    perform 1 from storage.objects o where o.bucket_id = 'invitation-assets' and o.name = path for key share;
    if not found then raise exception using errcode = '23514', message = 'Publication asset is missing'; end if;
  end loop;

  update public.invitation_publications set
    published_snapshot = p_snapshot,
    theme_configuration = p_snapshot->'theme_configuration',
    bride_name = case when publication.template_id = 'the-reunion' then null
      else p_snapshot #>> '{content,wedding,couple,bride,name}' end,
    groom_name = case when publication.template_id = 'the-reunion' then null
      else p_snapshot #>> '{content,wedding,couple,groom,name}' end,
    asset_paths = expected_paths,
    updated_at = clock_timestamp()
  where id = publication.id;

  return jsonb_build_object(
    'publication_id', publication.id,
    'invitation_id', publication.invitation_id,
    'slug', publication.slug,
    'updated_at', (select p.updated_at from public.invitation_publications p where p.id = publication.id),
    'published_at', publication.published_at,
    'expires_at', publication.expires_at,
    'status', publication.status
  );
end
$$;
revoke all on function public.update_invitation_publication_snapshot_before_partner_guard(uuid,uuid,uuid,timestamptz,jsonb,text)
  from public, anon, authenticated, service_role;
