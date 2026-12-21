-- Republishing updates an existing URL; changing it would invalidate links
-- already sent to guests. New URLs require a separate paid publication.
create function public.guard_published_invitation_url()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'published' and old.wedding_slug is distinct from new.wedding_slug then
    raise exception using errcode = '22023', message = 'Cannot change a published invitation URL';
  end if;
  return new;
end
$$;
revoke all on function public.guard_published_invitation_url() from public, anon, authenticated;
create trigger invitations_guard_published_url before update of wedding_slug on public.invitations
  for each row execute function public.guard_published_invitation_url();

alter function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  rename to republish_wedding_invitation_before_url_lock;
revoke all on function public.republish_wedding_invitation_before_url_lock(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  from public, anon, authenticated, service_role;

create function public.republish_wedding_invitation(
  target_id uuid, target_owner uuid, candidate text, snapshot jsonb, asset_paths text[],
  expected_updated_at timestamptz, expected_draft_revision timestamptz, expected_plan text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare existing_slug text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Republication requires the trusted server boundary';
  end if;
  if candidate is null then
    raise exception using errcode = '22023', message = 'Invalid wedding slug';
  end if;
  perform public.lock_wedding_slug(candidate);
  select i.wedding_slug into existing_slug from public.invitations i
    where i.id = target_id and i.owner_id = target_owner for update;
  if not found then
    raise no_data_found using message = 'Invitation not found for owner';
  end if;
  if existing_slug is distinct from candidate then
    raise exception using errcode = '22023', message = 'Republication cannot change the published URL';
  end if;
  return public.republish_wedding_invitation_before_url_lock(
    target_id, target_owner, candidate, snapshot, asset_paths,
    expected_updated_at, expected_draft_revision, expected_plan
  );
end
$$;
revoke all on function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)
  to service_role;
