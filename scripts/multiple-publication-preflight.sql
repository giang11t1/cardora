-- READ ONLY. Run in Supabase SQL Editor before any of the 17 migrations.
-- STOP on any FAIL or SKIP. Investigate every WARN before proceeding.
-- This checks observable prerequisites, not the history or bodies of every
-- legacy function. Compare migration history and test the actual deployment too.
with
required_columns(relation, columns) as (values
  ('public.invitations', 'id:uuid owner_id:uuid template_id:text title:text content:jsonb theme_configuration:jsonb status:text created_at:timestamptz updated_at:timestamptz wedding_slug:text published_at:timestamptz published_snapshot:jsonb draft_revision:timestamptz published_revision:timestamptz published_template_id:text'),
  ('public.invitation_publication_entitlements', 'id:uuid owner_id:uuid invitation_id:uuid source:text package_id:text status:text expires_at:timestamptz created_at:timestamptz'),
  ('public.payment_orders', 'id:uuid user_id:uuid invitation_id:uuid plan_key:text wedding_slug:text amount:int4 currency:text provider:text provider_order_code:int8 provider_payment_link_id:text checkout_url:text status:text fulfillment_status:text expires_at:timestamptz paid_at:timestamptz fulfilled_at:timestamptz created_at:timestamptz updated_at:timestamptz provider_qr_code:text'),
  ('public.payment_preparations', 'id:uuid user_id:uuid invitation_id:uuid payment_order_id:uuid plan_key:text wedding_slug:text content_snapshot:jsonb asset_map:jsonb status:text expires_at:timestamptz created_at:timestamptz updated_at:timestamptz entitlement_version:int2'),
  ('public.payment_preparation_asset_batches', 'id:uuid user_id:uuid invitation_id:uuid asset_map:jsonb preparation_id:uuid status:text created_at:timestamptz last_cleanup_at:timestamptz'),
  ('public.payment_fulfillment_attempts', 'token:uuid payment_order_id:uuid status:text lease_expires_at:timestamptz failure_code:text created_at:timestamptz finished_at:timestamptz'),
  ('public.payment_fulfillment_assets', 'token:uuid source_path:text destination_path:text'),
  ('public.payment_events', 'id:uuid payment_order_id:uuid provider_event_key:text event_type:text processed_at:timestamptz created_at:timestamptz'),
  ('public.invitation_published_assets', 'owner_id:uuid invitation_id:uuid object_name:text'),
  ('public.invitation_republication_assets', 'owner_id:uuid invitation_id:uuid object_name:text created_at:timestamptz'),
  ('public.invitation_rsvps', 'id:uuid invitation_id:uuid full_name:text attending:bool attendee_count:int4 guest_side:text submitted_at:timestamptz submission_key:text'),
  ('storage.objects', 'id:uuid bucket_id:text name:text owner_id:text metadata:jsonb'),
  ('storage.buckets', 'id:text public:bool'),
  ('auth.users', 'id:uuid')
),
expected_columns as (
  select relation, split_part(c, ':', 1) as name, split_part(c, ':', 2) as type
  from required_columns cross join lateral unnest(string_to_array(columns, ' ')) c
),
missing_columns as (
  select e.* from expected_columns e
  where not exists (
    select 1 from pg_attribute a
    where a.attrelid = to_regclass(e.relation) and a.attname = e.name
      and a.atttypid = to_regtype(e.type) and a.attnum > 0 and not a.attisdropped
  )
),
required_functions(signature) as (values
  ('auth.uid()'), ('auth.role()'),
  ('public.lock_wedding_slug(text)'),
  ('public.snapshot_storage_paths(jsonb)'),
  ('public.paid_entitlement_unexpired(text,timestamptz,timestamptz)'),
  ('public.invitation_paid_access(uuid,uuid)'),
  ('public.assert_fulfillment_ready(uuid)'),
  ('public.record_payment_event(uuid,text,text)'),
  ('public.guard_payment_fulfillment_completion()'),
  ('public.complete_payment_fulfillment(uuid,uuid,jsonb,text[])'),
  ('public.cancel_verified_payment_order(uuid,uuid,bigint,text,integer,text,integer,text)'),
  ('public.publish_wedding_invitation(uuid,uuid,text,jsonb,text[])'),
  ('public.republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)'),
  ('public.get_published_invitation(text)'),
  ('public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid)'),
  ('public.check_wedding_slug_available(text,uuid)')
),
-- Dynamic SELECTs allow missing legacy tables/columns to be reported rather
-- than causing a parse-time failure. No application routines are executed.
data_checks(name, severity, query) as (values
  ('private invitation-assets bucket', 'FAIL', $q$select count(*) as n from storage.buckets where id='invitation-assets' and public=false$q$),
  ('malformed published snapshots or invalid slugs', 'FAIL', $q$select count(*) as n from public.invitations where status='published' and (wedding_slug is null or char_length(wedding_slug) not between 3 and 60 or wedding_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or wedding_slug in ('admin','api','auth','editor','login','logout','register','settings','support','templates','www') or published_at is null or published_snapshot is null or jsonb_typeof(published_snapshot) is distinct from 'object' or jsonb_typeof(published_snapshot->'theme_configuration') is distinct from 'object')$q$),
  ('duplicate published slugs', 'FAIL', $q$select count(*) as n from (select wedding_slug from public.invitations where status='published' group by wedding_slug having count(*)>1) x$q$),
  ('duplicate unresolved payments per invitation', 'FAIL', $q$select count(*) as n from (select invitation_id from public.payment_orders where status='pending' or (status='paid' and fulfillment_status<>'completed') group by invitation_id having count(*)>1) x$q$),
  ('pending or unfulfilled paid orders; reconcile before cutover', 'WARN', $q$select count(*) as n from public.payment_orders where status='pending' or (status='paid' and fulfillment_status<>'completed')$q$),
  ('published paid invitations lacking a matching completed order', 'WARN', $q$select count(*) as n from public.invitations i join public.invitation_publication_entitlements e on e.invitation_id=i.id and e.owner_id=i.owner_id and e.source='payment' where i.status='published' and not exists (select 1 from public.payment_orders o where o.invitation_id=i.id and o.user_id=i.owner_id and o.wedding_slug=i.wedding_slug and o.plan_key=e.package_id and o.status='paid' and o.fulfillment_status='completed' and o.paid_at is not null and o.fulfilled_at is not null)$q$),
  ('published asset references missing in Storage', 'WARN', $q$select count(*) as n from public.invitation_published_assets a where not exists (select 1 from storage.objects o where o.bucket_id='invitation-assets' and o.name=a.object_name)$q$),
  ('legacy RSVP rows without a published source', 'WARN', $q$select count(*) as n from public.invitation_rsvps r where not exists (select 1 from public.invitations i where i.id=r.invitation_id and i.status='published')$q$),
  ('drafts with local or storage asset references; inspect and verify after migration', 'WARN', $q$select count(*) as n from public.invitations i where jsonb_path_exists(jsonb_build_array(i.content,i.theme_configuration), '$.** ? (@.type() == "string" && (@ starts with "local:" || @ starts with "local-image:" || @ starts with "storage://"))')$q$)
),
data_results as (
  select name, severity,
    case when exists (select 1 from missing_columns) then null
      else ((xpath('/table/row/n/text()', query_to_xml(query, false, false, '')))[1]::text)::bigint end as n
  from data_checks
),
results as (
  select case when count(*)=0 then 'PASS' else 'FAIL' end as status,
    'legacy tables and typed columns' as check_name,
    coalesce(string_agg(relation||'.'||name||':'||type, ', ' order by relation,name), 'all required columns present') as detail
  from missing_columns
  union all
  select case when to_regprocedure(signature) is null then 'FAIL' else 'PASS' end,
    'function '||signature, 'signature only; body and grants require review'
  from required_functions
  union all
  select case when exists (select 1 from pg_constraint where conrelid=to_regclass('public.invitations') and contype in ('p','u') and pg_get_constraintdef(oid)='UNIQUE (id, owner_id)') then 'PASS' else 'FAIL' end,
    'invitations composite owner key', 'UNIQUE (id, owner_id) required for new foreign keys'
  union all
  select case when exists (select 1 from pg_constraint where conrelid=to_regclass('public.invitation_publication_entitlements') and conname='invitation_publication_entitl_owner_id_invitation_id_source_key' and pg_get_constraintdef(oid)='UNIQUE (owner_id, invitation_id, source)') then 'PASS' else 'FAIL' end,
    'legacy entitlement constraint', 'exact constraint name and columns required'
  union all
  select case when to_regclass('public.payment_orders_one_unresolved_invitation_idx') is not null then 'PASS' else 'FAIL' end,
    'legacy unresolved payment index', 'required by DROP INDEX'
  union all
  select case when exists (select 1 from pg_trigger where tgrelid=to_regclass('public.payment_orders') and tgname='payment_orders_guard_fulfillment_completion' and not tgisinternal and tgenabled <> 'D') then 'PASS' else 'FAIL' end,
    'legacy fulfillment guard trigger', 'required by DROP TRIGGER'
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'no partial new migration objects', coalesce(string_agg(name, ', '), 'no new tables found')
  from (select name from unnest(array['invitation_publications','invitation_guestbook_entries','pending_publication_operations','pending_publication_assets','invitation_draft_assets','invitation_asset_identities','invitation_asset_deletion_claims','invitation_asset_cleanup_cursor','wedding_slug_lock_keys']) name where to_regclass('public.'||name) is not null) existing
  union all
  select case when count(*)=0 then 'PASS' else 'FAIL' end,
    'no partial new migration columns', coalesce(string_agg(rel||'.'||col, ', '), 'no new columns found')
  from (values ('public.invitation_publication_entitlements','publication_id'),
    ('public.payment_orders','publication_id'), ('public.payment_orders','upgrade_from_plan'),
    ('public.invitation_rsvps','publication_id'), ('public.invitation_rsvps','event_responses')) x(rel,col)
  where exists (select 1 from pg_attribute where attrelid=to_regclass(rel) and attname=col and attnum>0 and not attisdropped)
  union all
  select case when to_regclass('supabase_migrations.schema_migrations') is null then 'WARN'
      when ((xpath('/table/row/n/text()', query_to_xml(
        'select count(*) as n from supabase_migrations.schema_migrations where version >= ''20261219100000'' and version <= ''20261222120000''',
        false, false, '')))[1]::text)::bigint > 0 then 'FAIL'
      else 'PASS' end,
    'new migration history', 'history is advisory: SQL Editor executions may not be recorded; inspect schema and your execution log'
  union all
  select case when not exists (select 1 from pg_roles where rolname=r) then 'FAIL' else 'PASS' end,
    'role '||r, 'required Supabase role'
  from unnest(array['anon','authenticated','service_role']) r
  union all
  select case when n is null then 'SKIP' when name='private invitation-assets bucket' and n=1 then 'PASS'
      when name='private invitation-assets bucket' then 'FAIL'
      when n=0 then 'PASS' else severity end,
    name, case when n is null then 'legacy columns missing; data check not run' else 'count='||n end
  from data_results
)
select status, check_name, detail from results
order by case status when 'FAIL' then 0 when 'SKIP' then 1 when 'WARN' then 2 else 3 end, check_name;
