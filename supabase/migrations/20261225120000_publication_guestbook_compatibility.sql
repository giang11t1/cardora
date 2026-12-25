-- Resolve paid access through the existing publication resolver, including legacy payments.
-- No snapshots, entitlements, payments, or historical messages are rewritten.
create or replace function public.get_publication_guestbook(p_publication_id uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare publication public.invitation_publications%rowtype; resolved jsonb; snapshot jsonb;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store, max-age=0"}]', true);
  select * into publication from public.invitation_publications
  where id = p_publication_id and slug = p_slug and status = 'published';
  if not found or (publication.expires_at is not null and publication.expires_at <= clock_timestamp()) then return null; end if;
  resolved := public.get_published_invitation(p_slug);
  if resolved is null or resolved->>'status' = 'expired'
    or resolved->>'publication_id' is distinct from publication.id::text
    or coalesce(resolved->>'plan', '') not in ('premium','luxury') then return null; end if;
  snapshot := publication.published_snapshot;
  if coalesce(snapshot#>'{content,wedding,guestbook,enabled}', 'true'::jsonb) <> 'true'::jsonb
    or coalesce(snapshot#>'{content,wedding,sections,guestbook}', 'true'::jsonb) <> 'true'::jsonb
    or coalesce(snapshot#>'{theme_configuration,liveWishes,guestbookEnabled}', 'true'::jsonb) <> 'true'::jsonb
    or (snapshot#>'{content,draft,visibleSections}' is not null
      and not (snapshot#>'{content,draft,visibleSections}' @> '["guestbook"]'::jsonb)) then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', entry.id, 'name', entry.author_name, 'message', entry.message, 'createdAt', entry.created_at
    ) order by entry.created_at desc, entry.id)
    from (
      select id, author_name, message, created_at from public.invitation_guestbook_entries
      where publication_id = publication.id order by created_at desc, id limit 100
    ) entry
  ), '[]'::jsonb);
end
$$;
revoke all on function public.get_publication_guestbook(uuid,text) from public, anon, authenticated;
grant execute on function public.get_publication_guestbook(uuid,text) to service_role;

create or replace function public.submit_publication_guestbook(
  p_publication_id uuid, p_slug text, p_author_name text, p_message text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare publication public.invitation_publications%rowtype; entry_id uuid; submitted_at timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise insufficient_privilege using message = 'Guestbook submission must use the trusted server boundary';
  end if;
  if p_publication_id is null or p_slug is null
    or char_length(btrim(coalesce(p_author_name, ''))) not between 1 and 60
    or char_length(btrim(coalesce(p_message, ''))) not between 1 and 500
    or translate(p_author_name, E'\t\n\r', '') ~ '[<>[:cntrl:]]'
    or translate(p_message, E'\t\n\r', '') ~ '[<>[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Invalid guestbook message';
  end if;
  select * into publication from public.invitation_publications
  where id = p_publication_id and slug = p_slug and status = 'published' for share;
  if not found or public.get_publication_guestbook(p_publication_id, p_slug) is null then
    raise exception using errcode = 'P0002', message = 'Published Guestbook is unavailable';
  end if;
  if coalesce(publication.published_snapshot#>'{theme_configuration,liveWishes,allowSubmissions}', 'true'::jsonb) <> 'true'::jsonb then
    raise exception using errcode = '22023', message = 'Guestbook is not accepting submissions';
  end if;
  insert into public.invitation_guestbook_entries(publication_id, author_name, message)
  values (publication.id, btrim(p_author_name), btrim(p_message))
  returning id, created_at into entry_id, submitted_at;
  return jsonb_build_object('id', entry_id, 'name', btrim(p_author_name),
    'message', btrim(p_message), 'createdAt', submitted_at);
end
$$;
revoke all on function public.submit_publication_guestbook(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_publication_guestbook(uuid,text,text,text) to service_role;
