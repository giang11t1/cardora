-- Apply after 20261217090000. Do not rerun the earlier migration: its metadata
-- backfill invokes invitations_set_updated_at, advancing the row timestamp.
-- Draft saves now compare draft_revision; publication still locks updated_at.
create or replace function public.track_invitation_publication_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare paid_revision timestamptz;
begin
  if tg_op = 'INSERT' then
    new.draft_revision := new.updated_at;
    return new;
  end if;
  if row(new.template_id, new.title, new.content, new.theme_configuration)
    is distinct from row(old.template_id, old.title, old.content, old.theme_configuration) then
    -- now() is fixed at transaction start. A transaction waiting for another
    -- writer must still produce a strictly newer, distinct draft token.
    new.draft_revision := greatest(clock_timestamp(), old.draft_revision + interval '1 microsecond');
  else
    new.draft_revision := old.draft_revision;
  end if;
  if new.published_snapshot is distinct from old.published_snapshot
    or new.published_at is distinct from old.published_at then
    select (p.content_snapshot->>'updated_at')::timestamptz into paid_revision
      from public.payment_preparations p join public.payment_orders o on o.id = p.payment_order_id
      where p.invitation_id = new.id and p.user_id = new.owner_id
        and o.status = 'paid' and o.fulfillment_status = 'processing'
        and o.wedding_slug = new.wedding_slug limit 1;
    new.published_revision := case when paid_revision = old.updated_at then new.draft_revision
      else coalesce(paid_revision, new.draft_revision) end;
    select p.content_snapshot->>'template_id' into new.published_template_id
      from public.payment_preparations p join public.payment_orders o on o.id = p.payment_order_id
      where p.invitation_id = new.id and p.user_id = new.owner_id
        and o.status = 'paid' and o.fulfillment_status = 'processing'
        and o.wedding_slug = new.wedding_slug limit 1;
    new.published_template_id := coalesce(new.published_template_id, new.template_id);
  end if;
  if new.published_snapshot is null then new.published_revision := null; end if;
  return new;
end
$$;
revoke all on function public.track_invitation_publication_revision() from public, anon, authenticated;
