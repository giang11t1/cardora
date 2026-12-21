-- READ ONLY. Run only after all 17 migrations have succeeded.
-- FAIL requires investigation; WARN requires review. This does not test the
-- running application, Storage bytes, external schedulers, or migration history.
with checks(status, check_name, detail) as (
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'legacy publication backfill', 'missing or differing published legacy snapshots/slugs: '||count(*)
  from public.invitations i left join public.invitation_publications p
    on p.invitation_id=i.id and p.owner_id=i.owner_id and p.legacy
  where i.status='published' and (p.id is null or p.slug is distinct from i.wedding_slug
    or p.status is distinct from 'published' or p.published_snapshot is distinct from i.published_snapshot
    or p.published_at is distinct from i.published_at)
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'legacy expiration backfill', 'legacy expiry mismatches: '||count(*)
  from public.invitation_publications p join public.invitation_publication_entitlements e
    on e.invitation_id=p.invitation_id and e.owner_id=p.owner_id and e.source='payment' and e.publication_id is null
  where p.legacy and p.expires_at is distinct from e.expires_at
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'legacy payment associations', 'unlinked or wrongly linked historical orders for legacy publications: '||count(*)
  from public.payment_orders o join public.invitation_publications p
    on p.invitation_id=o.invitation_id and p.owner_id=o.user_id and p.legacy
  where o.publication_id is distinct from p.id
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'legacy RSVP associations', 'unlinked or wrongly linked responses for legacy publications: '||count(*)
  from public.invitation_rsvps r join public.invitation_publications p on p.invitation_id=r.invitation_id and p.legacy
  where r.publication_id is distinct from p.id
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'legacy publication asset mappings', 'legacy published asset references missing from publication snapshot: '||count(*)
  from public.invitation_published_assets a join public.invitation_publications p
    on p.invitation_id=a.invitation_id and p.owner_id=a.owner_id and p.legacy
  where not (a.object_name=any(p.asset_paths))
  union all
  select case when count(*)=0 then 'PASS' else 'WARN' end,
    'missing referenced Storage objects', 'published asset paths missing from Storage: '||count(*)
  from public.invitation_publications p cross join lateral unnest(p.asset_paths) a(path)
  where not exists (select 1 from storage.objects o where o.bucket_id='invitation-assets' and o.name=a.path)
  union all
  select case when count(*)=0 then 'PASS' else 'WARN' end,
    'unresolved draft assets', 'draft references requiring review/verification: '||count(*)
  from public.invitation_draft_assets where object_name is null
  union all
  select case when count(*)=0 then 'PASS' else 'WARN' end,
    'legacy paid publication order mismatch', 'public URLs that may now resolve as expired: '||count(*)
  from public.invitation_publications p join public.invitation_publication_entitlements e
    on e.invitation_id=p.invitation_id and e.owner_id=p.owner_id and e.source='payment' and e.publication_id is null
  where p.legacy and p.status='published' and not exists (
    select 1 from public.payment_orders o where o.invitation_id=p.invitation_id and o.user_id=p.owner_id
      and o.wedding_slug=p.slug and o.plan_key=e.package_id and o.status='paid'
      and o.fulfillment_status='completed' and o.paid_at is not null and o.fulfilled_at is not null
      and (o.publication_id is null or o.publication_id=p.id))
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'independent payment and entitlement associations', 'unpaid or unentitled independent publications: '||count(*)
  from public.invitation_publications p where not p.legacy and not exists (
    select 1 from public.invitation_publication_entitlements e
    join public.payment_orders o on o.publication_id=p.id and o.invitation_id=p.invitation_id
      and o.user_id=p.owner_id and o.plan_key=e.package_id and o.wedding_slug=p.slug
      and o.status='paid' and o.fulfillment_status='completed'
    where e.publication_id=p.id and e.invitation_id=p.invitation_id and e.owner_id=p.owner_id and e.source='payment')
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'publication slug uniqueness', 'duplicate slugs: '||count(*)
  from (select slug from public.invitation_publications group by slug having count(*)>1) d
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'RLS on new owner data', 'tables missing enabled RLS: '||count(*)
  from (values ('invitation_publications'),('invitation_guestbook_entries'),
    ('pending_publication_operations'),('pending_publication_assets'),('invitation_draft_assets'),
    ('invitation_asset_identities'),('invitation_asset_deletion_claims')) t(name)
  where not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname=t.name and c.relrowsecurity)
  union all
  select case when has_table_privilege('authenticated','public.invitation_publications','SELECT')
      and not has_table_privilege('anon','public.invitation_publications','SELECT')
      and not has_table_privilege('authenticated','public.invitation_publications','INSERT')
      and has_table_privilege('service_role','public.invitation_publications','INSERT')
    then 'PASS' else 'FAIL' end,
    'publication table privileges', 'authenticated read, no anonymous read or authenticated insert; service insert'
  union all
  select case when has_function_privilege('service_role','public.fulfill_pending_paid_publication(uuid,uuid,jsonb,text[])','EXECUTE')
      and not has_function_privilege('anon','public.fulfill_pending_paid_publication(uuid,uuid,jsonb,text[])','EXECUTE')
      and not has_function_privilege('authenticated','public.fulfill_pending_paid_publication(uuid,uuid,jsonb,text[])','EXECUTE')
    then 'PASS' else 'FAIL' end,
    'fulfillment RPC privileges', 'service role only'
  union all
  select case when exists (select 1 from storage.buckets where id='invitation-assets' and public=false) then 'PASS' else 'FAIL' end,
    'private invitation-assets bucket', 'existing bucket remains private'
  union all
  select 'INFO', 'inventory',
    'invitations='||(select count(*) from public.invitations)||
    ', publications='||(select count(*) from public.invitation_publications)||
    ', orders='||(select count(*) from public.payment_orders)||
    ', RSVP='||(select count(*) from public.invitation_rsvps)
)
select * from checks
order by case status when 'FAIL' then 0 when 'WARN' then 1 when 'INFO' then 2 else 3 end, check_name;
