-- Strictly read-only; run after the approved migration, before deploying the application.
begin transaction read only;
with expected(signature, body_md5) as (values
  ('public.get_publication_guestbook(uuid,text)', 'd3544d41ecabe50a1a9aa7894c8b59d6'),
  ('public.submit_publication_guestbook(uuid,text,text,text)', '33ed714018f6358563355bca18c92093'))
select case when p.oid is not null and md5(p.prosrc) = e.body_md5
    and p.prosecdef and p.proconfig @> array['search_path=""']
    and pg_get_function_result(p.oid) = 'jsonb'
    and has_function_privilege('service_role', p.oid, 'EXECUTE')
    and not has_function_privilege('anon', p.oid, 'EXECUTE')
    and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
    then 'PASS' else 'FAIL' end as result,
  'installed_compatibility' as check_name, e.signature, md5(p.prosrc) as installed_body_md5,
  pg_get_userbyid(p.proowner) as owner, p.proconfig as settings, p.proacl::text as execution_acl
from expected e left join pg_proc p on p.oid = to_regprocedure(e.signature);

with expected(signature) as (values
  ('public.get_publication_guestbook(uuid,text)'),
  ('public.submit_publication_guestbook(uuid,text,text,text)'))
select case when p.oid is null then 'FAIL'
    when exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where a.privilege_type = 'EXECUTE'
        and a.grantee not in (p.proowner, (select oid from pg_roles where rolname = 'service_role')))
      then 'WARN' else 'PASS' end as result,
  'unexpected_execution_grants' as check_name, e.signature
from expected e left join pg_proc p on p.oid = to_regprocedure(e.signature);

select case when c.relrowsecurity then 'PASS' else 'FAIL' end as result,
  'guestbook_rls' as check_name, c.relrowsecurity, c.relforcerowsecurity,
  pg_get_userbyid(c.relowner) as owner,
  (select count(*) from pg_policy where polrelid = c.oid) as policy_count
from pg_class c where c.oid = to_regclass('public.invitation_guestbook_entries');

select 'PASS' as result, 'guestbook_policies_compare_with_preflight' as check_name,
  pol.polname, pol.polcmd, pol.polpermissive,
  pol.polroles, pg_get_expr(pol.polqual, pol.polrelid) as using_expression,
  pg_get_expr(pol.polwithcheck, pol.polrelid) as check_expression
from pg_policy pol where pol.polrelid = to_regclass('public.invitation_guestbook_entries');

select 'PASS' as result, 'guestbook_constraints_compare_with_preflight' as check_name,
  conname, pg_get_constraintdef(oid) as constraint_definition
from pg_constraint where conrelid = to_regclass('public.invitation_guestbook_entries');

-- Aggregate authorization probe: returns booleans/counts only, never private messages.
with publications as (
  select p.id, p.slug, p.status, p.expires_at, p.legacy, p.published_snapshot as snapshot,
    public.get_published_invitation(p.slug) as resolved,
    public.get_publication_guestbook(p.id, p.slug) is not null as readable
  from public.invitation_publications p
), expected as (
  select *, coalesce(status = 'published' and (expires_at is null or expires_at > now())
    and resolved->>'publication_id' = id::text
    and resolved->>'status' is distinct from 'expired'
    and resolved->>'plan' in ('premium','luxury')
    and coalesce(snapshot#>'{content,wedding,guestbook,enabled}', 'true'::jsonb) = 'true'::jsonb
    and coalesce(snapshot#>'{content,wedding,sections,guestbook}', 'true'::jsonb) = 'true'::jsonb
    and coalesce(snapshot#>'{theme_configuration,liveWishes,guestbookEnabled}', 'true'::jsonb) = 'true'::jsonb
    and (snapshot#>'{content,draft,visibleSections}' is null
      or snapshot#>'{content,draft,visibleSections}' @> '["guestbook"]'::jsonb), false) as should_read
  from publications
)
select case when count(*) filter (where readable is distinct from should_read) = 0 then 'PASS' else 'FAIL' end as result,
  'publication_authorization' as check_name, legacy, count(*) as publications,
  count(*) filter (where should_read) as eligible_enabled,
  count(*) filter (where readable is distinct from should_read) as mismatches
from expected group by legacy order by legacy;

select case when to_regprocedure('public.submit_publication_wedding_rsvp(uuid,text,text,boolean,integer,text,uuid,jsonb)') is not null
    and to_regprocedure('public.submit_public_wedding_rsvp(text,text,boolean,integer,text,uuid)') is not null
    then 'PASS' else 'FAIL' end as result, 'rsvp_signatures_preserved' as check_name;

with required(table_name) as (values
  ('public.invitation_publications'), ('public.invitation_publication_entitlements'),
  ('public.payment_orders'), ('public.invitation_guestbook_entries'))
select case when to_regclass(table_name) is null then 'FAIL' else 'PASS' end as result,
  'protected_records_compare_with_preflight' as check_name, table_name,
  case when to_regclass(table_name) is not null then query_to_xml(
    format('select count(*) as row_count, md5(coalesce(string_agg(md5(to_jsonb(r)::text), '''' order by md5(to_jsonb(r)::text)), '''')) as records_md5 from %s r',
      to_regclass(table_name)), true, false, '')::text end as aggregate_fingerprint
from required;

select 'WARN' as result, 'external_baseline_comparison' as check_name,
  'Compare captured function owners, ACLs, RLS policies and protected-table fingerprints with preflight. No production submission is performed by this script.' as detail;
rollback;
