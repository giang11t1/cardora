-- Run manually in the Supabase SQL Editor. No customer fields or message text.
-- Export all result sets, especially function_definition and execution_acl, before migration.
begin transaction read only;

with required(signature) as (values
  ('public.get_publication_guestbook(uuid,text)'),
  ('public.submit_publication_guestbook(uuid,text,text,text)'),
  ('public.get_published_invitation(text)'),
  ('auth.role()'),
  ('public.paid_entitlement_unexpired(text,timestamp with time zone,timestamp with time zone)'),
  ('public.submit_publication_wedding_rsvp(uuid,text,text,boolean,integer,text,uuid,jsonb)'))
select case when to_regprocedure(signature) is null then 'FAIL' else 'PASS' end as result,
  'required_function' as check_name, signature
from required;

select case when count(*) = 2 then 'PASS' else 'WARN' end as result,
  'guestbook_overload_count' as check_name, count(*) as installed_overloads,
  'Expected two public Guestbook functions; inspect any extra overloads before release' as detail
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('get_publication_guestbook','submit_publication_guestbook');

with required(table_name, column_name) as (values
  ('public.invitation_publications','id'), ('public.invitation_publications','invitation_id'),
  ('public.invitation_publications','owner_id'), ('public.invitation_publications','slug'),
  ('public.invitation_publications','status'), ('public.invitation_publications','legacy'),
  ('public.invitation_publications','expires_at'), ('public.invitation_publications','published_snapshot'),
  ('public.invitation_guestbook_entries','id'), ('public.invitation_guestbook_entries','publication_id'),
  ('public.invitation_guestbook_entries','author_name'), ('public.invitation_guestbook_entries','message'),
  ('public.invitation_guestbook_entries','created_at'), ('public.invitation_rsvps','event_responses'))
select case when a.attname is null then 'FAIL' else 'PASS' end as result,
  'required_column' as check_name, r.table_name, r.column_name,
  format_type(a.atttypid, a.atttypmod) as installed_type
from required r left join pg_attribute a on a.attrelid = to_regclass(r.table_name)
  and a.attname = r.column_name and a.attnum > 0 and not a.attisdropped;

with required(table_name) as (values
  ('public.invitation_publications'), ('public.invitation_publication_entitlements'),
  ('public.payment_orders'), ('public.invitation_guestbook_entries'), ('public.invitation_rsvps'))
select case when to_regclass(table_name) is null then 'FAIL' else 'PASS' end as result,
  'required_table' as check_name, table_name
from required;

with expected(signature, body_md5) as (values
  ('public.get_publication_guestbook(uuid,text)', 'd3544d41ecabe50a1a9aa7894c8b59d6'),
  ('public.submit_publication_guestbook(uuid,text,text,text)', '33ed714018f6358563355bca18c92093'))
select case when p.oid is null then 'FAIL'
    when md5(p.prosrc) = e.body_md5 then 'PASS' else 'WARN' end as result,
  'compatibility_definition' as check_name, e.signature,
  case when p.oid is null then 'Function missing'
    when md5(p.prosrc) = e.body_md5 then 'Exact compatibility body already present'
    else 'Definition differs: review before deciding whether migration is required' end as detail,
  md5(p.prosrc) as installed_body_md5,
  pg_get_function_result(p.oid) as return_type,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_userbyid(p.proowner) as owner,
  l.lanname as language, p.prosecdef as security_definer, p.proconfig as settings,
  p.proacl::text as execution_acl, pg_get_functiondef(p.oid) as function_definition
from expected e left join pg_proc p on p.oid = to_regprocedure(e.signature)
left join pg_language l on l.oid = p.prolang;

with expected(signature) as (values
  ('public.get_publication_guestbook(uuid,text)'),
  ('public.submit_publication_guestbook(uuid,text,text,text)'))
select case when p.oid is null then 'FAIL'
    when exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where a.privilege_type = 'EXECUTE'
        and a.grantee not in (p.proowner, (select oid from pg_roles where rolname = 'service_role')))
      then 'WARN' else 'PASS' end as result,
  'unexpected_execution_grants' as check_name, e.signature,
  'Review any EXECUTE grants beyond the function owner and service_role before approval.' as detail
from expected e left join pg_proc p on p.oid = to_regprocedure(e.signature);

-- This SELECT returns rollback text only; it never executes the generated DDL.
-- Save securely outside the repository. Review before any rollback execution.
with expected(signature) as (values
  ('public.get_publication_guestbook(uuid,text)'),
  ('public.submit_publication_guestbook(uuid,text,text,text)'))
select case when p.oid is null then 'FAIL' else 'PASS' end as result,
  'rollback_capture_only' as check_name, e.signature,
  pg_get_functiondef(p.oid) || E';\n'
    || format('alter function %s owner to %I;', e.signature, pg_get_userbyid(p.proowner)) || E'\n'
    || format('revoke all on function %s from public, anon, authenticated, service_role;', e.signature) || E'\n'
    || coalesce((select string_agg(
      format('grant %s on function %s to %s%s;', a.privilege_type, e.signature,
        case when a.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end,
        case when a.is_grantable then ' with grant option' else '' end), E'\n' order by a.grantee)
      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a), '') as rollback_sql
from expected e left join pg_proc p on p.oid = to_regprocedure(e.signature);

with expected(signature) as (values
  ('public.get_publication_guestbook(uuid,text)'),
  ('public.submit_publication_guestbook(uuid,text,text,text)')),
roles as (
  select max(oid) filter (where rolname = 'anon') as anon,
    max(oid) filter (where rolname = 'authenticated') as authenticated,
    max(oid) filter (where rolname = 'service_role') as service_role
  from pg_roles
)
select case when p.oid is null or r.anon is null or r.authenticated is null or r.service_role is null then 'FAIL'
    when not p.prosecdef or pg_get_function_result(p.oid) <> 'jsonb'
      or not coalesce(p.proconfig @> array['search_path=""'], false)
      or has_function_privilege(r.anon, p.oid, 'EXECUTE')
      or has_function_privilege(r.authenticated, p.oid, 'EXECUTE')
      or not has_function_privilege(r.service_role, p.oid, 'EXECUTE')
      or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where a.grantee = 0 and a.privilege_type = 'EXECUTE') then 'FAIL'
    else 'PASS' end as result,
  'function_security' as check_name, e.signature,
  pg_get_userbyid(p.proowner) as owner,
  case when p.oid is not null then has_function_privilege(r.service_role, p.oid, 'EXECUTE') end as service_can_execute,
  case when p.oid is not null then has_function_privilege(r.anon, p.oid, 'EXECUTE') end as anon_can_execute,
  case when p.oid is not null then has_function_privilege(r.authenticated, p.oid, 'EXECUTE') end as authenticated_can_execute
from expected e cross join roles r left join pg_proc p on p.oid = to_regprocedure(e.signature);

select case when c.relrowsecurity then 'PASS' else 'FAIL' end as result,
  'guestbook_rls' as check_name, c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls,
  pg_get_userbyid(c.relowner) as owner,
  (select count(*) from pg_policy where polrelid = c.oid) as policy_count
from pg_class c where c.oid = to_regclass('public.invitation_guestbook_entries');

select 'PASS' as result, 'guestbook_policies_capture' as check_name,
  pol.polname, pol.polcmd, pol.polpermissive,
  pol.polroles, pg_get_expr(pol.polqual, pol.polrelid) as using_expression,
  pg_get_expr(pol.polwithcheck, pol.polrelid) as check_expression
from pg_policy pol where pol.polrelid = to_regclass('public.invitation_guestbook_entries');

select 'PASS' as result, 'guestbook_constraints_capture' as check_name,
  conname, pg_get_constraintdef(oid) as constraint_definition
from pg_constraint where conrelid = to_regclass('public.invitation_guestbook_entries');

-- Aggregate fingerprints only; no raw row values leave the database.
-- Large tables may need an off-peak read-only snapshot/backup instead.
with required(table_name) as (values
  ('public.invitation_publications'), ('public.invitation_publication_entitlements'),
  ('public.payment_orders'), ('public.invitation_guestbook_entries'))
select case when to_regclass(table_name) is null then 'FAIL' else 'PASS' end as result,
  'protected_records_capture' as check_name, table_name,
  case when to_regclass(table_name) is not null then query_to_xml(
    format('select count(*) as row_count, md5(coalesce(string_agg(md5(to_jsonb(r)::text), '''' order by md5(to_jsonb(r)::text)), '''')) as records_md5 from %s r',
      to_regclass(table_name)), true, false, '')::text end as aggregate_fingerprint
from required;

select case when to_regclass('supabase_migrations.schema_migrations') is null then 'WARN' else 'PASS' end as result,
  'migration_history' as check_name,
  case when to_regclass('supabase_migrations.schema_migrations') is not null
    then query_to_xml(
      $query$select version from supabase_migrations.schema_migrations
      where version in ('20261222120000','20261224100000','20261224140000','20261225120000')
      order by version$query$, true, false, '')::text
    else 'Migration history unavailable; compare installed definitions instead' end as detail;

select case when to_regclass('public.invitation_publications') is null
    or to_regclass('public.invitation_publication_entitlements') is null
    or to_regclass('public.payment_orders') is null
    or to_regprocedure('public.get_published_invitation(text)') is null
    or to_regprocedure('public.paid_entitlement_unexpired(text,timestamp with time zone,timestamp with time zone)') is null
    then 'FAIL' else 'PASS' end as result,
  'aggregate_publication_inventory' as check_name,
  case when to_regclass('public.invitation_publications') is not null
    and to_regclass('public.invitation_publication_entitlements') is not null
    and to_regclass('public.payment_orders') is not null
    and to_regprocedure('public.get_published_invitation(text)') is not null
    and to_regprocedure('public.paid_entitlement_unexpired(text,timestamp with time zone,timestamp with time zone)') is not null then query_to_xml(
    $query$
    with eligible as (
      select p.legacy, p.published_snapshot as snapshot, p.id,
        public.get_published_invitation(p.slug) as resolved
      from public.invitation_publications p
      where p.status = 'published' and (p.expires_at is null or p.expires_at > now())
    )
    select case when count(*) filter (where
      (snapshot#>'{content,wedding,guestbook,enabled}' is not null
        and snapshot#>'{content,wedding,guestbook,enabled}' not in ('true'::jsonb,'false'::jsonb))
      or (snapshot#>'{content,draft,visibleSections}' is not null
        and jsonb_typeof(snapshot#>'{content,draft,visibleSections}') <> 'array')) > 0 then 'WARN' else 'PASS' end as result,
      legacy, resolved->>'plan' as plan, count(*) as eligible_publications,
      count(*) filter (where snapshot#>'{content,wedding,guestbook,enabled}' is null) as missing_enabled,
      count(*) filter (where snapshot#>'{content,wedding,sections,guestbook}' is null) as missing_section,
      count(*) filter (where snapshot#>'{theme_configuration,liveWishes,guestbookEnabled}' is null) as missing_live_flag,
      count(*) filter (where snapshot#>'{content,wedding,guestbook,enabled}' = 'false'::jsonb
        or snapshot#>'{content,wedding,sections,guestbook}' = 'false'::jsonb
        or snapshot#>'{theme_configuration,liveWishes,guestbookEnabled}' = 'false'::jsonb) as explicit_false,
      count(*) filter (where snapshot#>'{theme_configuration,liveWishes,enabled}' = 'false'::jsonb) as static_guestbooks,
      count(*) filter (where snapshot#>'{content,draft,visibleSections}' is not null
        and not (snapshot#>'{content,draft,visibleSections}' @> '["guestbook"]'::jsonb)) as hidden_draft_section,
      count(*) filter (where snapshot#>'{content,wedding,guestbook,enabled}' is not null
        and snapshot#>'{content,wedding,guestbook,enabled}' not in ('true'::jsonb,'false'::jsonb)) as invalid_enabled
    from eligible where resolved->>'publication_id' = id::text
      and resolved->>'status' is distinct from 'expired'
      and resolved->>'plan' in ('premium','luxury')
    group by legacy, resolved->>'plan' order by legacy, plan
    $query$, true, false, '')::text end as aggregate_counts;

select 'WARN' as result, 'decision_boundary' as check_name,
  'Exact body fingerprints plus security PASS indicate this migration is effectively installed. Different bodies require review, not blind replacement. Preserve explicit false and hidden sections. Production functional checks remain necessary.' as detail;
rollback;
