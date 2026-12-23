-- Read-only partner release verification. Safe to run against a schema where
-- migration execution stopped partway through; missing objects are reported, not dereferenced.
-- No bank/account values, partner names, or customer data are selected.
BEGIN READ ONLY;

WITH expected(object_name) AS (
  VALUES
    ('partners'), ('partner_members'), ('partner_customers'), ('partner_invitations'),
    ('partner_commission_settings'), ('partner_commission_rate_audit'),
    ('partner_referral_visits'), ('partner_referral_attributions'),
    ('partner_payment_attributions'), ('partner_commission_recovery_attempts'),
    ('partner_live_checkouts'), ('partner_commission_ledger'),
    ('partner_withdrawal_settings'), ('partner_bank_accounts'),
    ('partner_commission_holds'), ('partner_withdrawals'),
    ('partner_withdrawal_events'), ('partner_withdrawal_settings_audit')
)
SELECT
  'table' AS check_group,
  'public.' || e.object_name AS object_name,
  c.oid IS NOT NULL AS exists_now,
  COALESCE(c.relrowsecurity, false) AS rls_enabled,
  CASE WHEN c.oid IS NULL THEN 'FAIL: missing'
       WHEN NOT c.relrowsecurity THEN 'FAIL: RLS disabled'
       ELSE 'PASS' END AS result
FROM expected e
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = e.object_name
ORDER BY e.object_name;

WITH expected(index_name) AS (
  VALUES
    ('partner_one_owner_idx'),
    ('partner_commission_one_credit'),
    ('partner_one_unresolved_withdrawal'),
    ('partner_unique_transfer_reference')
)
SELECT
  'index' AS check_group,
  'public.' || e.index_name AS object_name,
  i.indexrelid IS NOT NULL AS exists_now,
  i.indisvalid AS valid,
  CASE WHEN i.indexrelid IS NULL THEN 'FAIL: missing'
       WHEN NOT i.indisvalid THEN 'FAIL: invalid index'
       ELSE 'PASS' END AS result
FROM expected e
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = e.index_name
LEFT JOIN pg_catalog.pg_index i ON i.indexrelid = c.oid
ORDER BY e.index_name;

WITH expected(policy_name, schema_name, table_name) AS (
  VALUES
    ('Partner invitation access restriction', 'public', 'invitations'),
    ('Partner publication access restriction', 'public', 'invitation_publications'),
    ('Partner payment access restriction', 'public', 'payment_orders'),
    ('Partner preparation access restriction', 'public', 'payment_preparations'),
    ('Partner pending publication restriction', 'public', 'pending_publication_operations'),
    ('Partner asset access restriction', 'storage', 'objects')
)
SELECT
  'restrictive-policy' AS check_group,
  e.schema_name || '.' || e.table_name || ':' || e.policy_name AS object_name,
  p.policyname IS NOT NULL AS exists_now,
  p.permissive,
  CASE WHEN p.policyname IS NULL THEN 'FAIL: missing restrictive policy'
       WHEN p.permissive <> 'RESTRICTIVE' THEN 'FAIL: expected restrictive policy'
       ELSE 'PASS' END AS result
FROM expected e
LEFT JOIN pg_catalog.pg_policies p
  ON p.schemaname = e.schema_name
 AND p.tablename = e.table_name
 AND p.policyname = e.policy_name
ORDER BY e.schema_name, e.table_name;

SELECT
  'business-classification-fk' AS check_group,
  'public.partner_invitations.invitation_id -> public.invitations.id' AS object_name,
  c.conname IS NOT NULL AS exists_now,
  CASE WHEN c.conname IS NULL THEN 'FAIL: missing FK'
       WHEN c.confdeltype <> 'r' THEN 'FAIL: expected ON DELETE RESTRICT'
       WHEN NOT c.convalidated THEN 'FAIL: FK is not validated'
       ELSE 'PASS' END AS result
FROM (SELECT pg_catalog.to_regclass('public.partner_invitations') AS relid) t
LEFT JOIN pg_catalog.pg_constraint c
  ON c.conrelid = t.relid AND c.conname = 'partner_invitations_invitation_id_fkey'
  AND c.contype = 'f';

-- Resolve exact PostgreSQL signatures with regprocedure. This avoids comparing
-- identity-argument display strings, which include names and formatting.
WITH expected(signature, expected_role) AS (
  VALUES
    ('is_partner_member(uuid)', 'authenticated'),
    ('has_active_partner_membership(uuid)', 'authenticated'),
    ('register_partner(text,text,text,text,text,boolean)', 'authenticated'),
    ('review_partner(uuid,text,text)', 'authenticated'),
    ('update_partner_settings(uuid,text,text,text,text,text)', 'authenticated'),
    ('is_active_partner_owner(uuid,uuid)', 'authenticated'),
    ('partner_invitation_allowed(uuid,uuid)', 'authenticated'),
    ('save_partner_customer(uuid,uuid,text,text,text,text,date,text,boolean,boolean)', 'authenticated'),
    ('create_partner_invitation(uuid,uuid,uuid,text,jsonb,jsonb)', 'authenticated'),
    ('republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)', 'service_role'),
    ('update_invitation_publication_snapshot(uuid,uuid,uuid,timestamptz,jsonb,text)', 'service_role'),
    ('unpublish_wedding_invitation(uuid)', 'authenticated'),
    ('mark_partner_live_checkout(uuid,uuid)', 'service_role'),
    ('issue_partner_referral(text,uuid,uuid)', 'service_role'),
    ('bind_partner_referral(uuid,uuid)', 'service_role'),
    ('record_partner_commission(uuid)', 'service_role'),
    ('reconcile_partner_commissions(integer)', 'service_role'),
    ('set_partner_commission_rate(uuid,integer)', 'authenticated'),
    ('set_default_partner_commission_rate(integer)', 'authenticated'),
    ('reverse_partner_commission(uuid,text)', 'authenticated'),
    ('read_partner_commissions(uuid)', 'authenticated'),
    ('save_partner_bank_account(uuid,text,text,text)', 'authenticated'),
    ('create_partner_withdrawal(uuid,bigint,uuid)', 'authenticated'),
    ('cancel_partner_withdrawal(uuid,text)', 'authenticated'),
    ('admin_transition_partner_withdrawal(uuid,text,text,text,boolean,boolean)', 'authenticated'),
    ('set_partner_withdrawal_settings(bigint,bigint,integer,integer)', 'authenticated'),
    ('read_partner_withdrawals(uuid)', 'authenticated'),
    ('read_admin_partner_withdrawals()', 'authenticated')
), resolved AS (
  SELECT e.signature, e.expected_role,
    pg_catalog.to_regprocedure('public.' || e.signature) AS routine
  FROM expected e
)
SELECT
  'routine' AS check_group,
  'public.' || signature AS object_name,
  routine IS NOT NULL AS exists_now,
  expected_role,
  p.prosecdef AS security_definer,
  p.proconfig AS function_settings,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
       THEN pg_catalog.has_function_privilege('anon', routine::oid, 'EXECUTE') END AS anon_execute,
  CASE WHEN routine IS NULL THEN 'FAIL: expected signature missing'
       WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = expected_role)
         THEN 'FAIL: expected role missing'
       WHEN NOT p.prosecdef THEN 'FAIL: expected SECURITY DEFINER'
       WHEN NOT coalesce(p.proconfig @> ARRAY['search_path=""'], false)
         THEN 'FAIL: expected empty search_path on SECURITY DEFINER routine'
       WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
         THEN 'FAIL: anon role missing'
       WHEN pg_catalog.has_function_privilege('anon', routine::oid, 'EXECUTE')
         THEN 'FAIL: anon can execute protected routine'
       WHEN signature = 'set_partner_withdrawal_settings(bigint,bigint,integer,integer)'
         AND pg_catalog.to_regclass('public.partner_commission_hold_releases') IS NOT NULL
         AND NOT pg_catalog.has_function_privilege(expected_role, routine::oid, 'EXECUTE')
         THEN 'PASS: obsolete withdrawal settings mutation disabled'
       WHEN signature = 'set_partner_withdrawal_settings(bigint,bigint,integer,integer)'
         AND pg_catalog.to_regclass('public.partner_commission_hold_releases') IS NOT NULL
         THEN 'FAIL: obsolete withdrawal settings mutation still granted'
       WHEN pg_catalog.has_function_privilege(expected_role, routine::oid, 'EXECUTE')
         THEN 'PASS: expected role can execute'
       ELSE 'FAIL: expected execute grant missing' END AS result
FROM resolved
LEFT JOIN pg_catalog.pg_proc p ON p.oid = routine::oid
ORDER BY signature;

SELECT
  'financial-table-privilege' AS check_group,
  'public.' || c.relname AS object_name,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
       THEN pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT') END AS authenticated_select,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
       THEN (pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT')
         OR pg_catalog.has_table_privilege('authenticated', c.oid, 'UPDATE')
         OR pg_catalog.has_table_privilege('authenticated', c.oid, 'DELETE')) END AS authenticated_write,
  CASE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
       THEN 'FAIL: authenticated role missing'
       WHEN c.relname = 'partner_bank_accounts'
         AND pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT')
       THEN 'FAIL: direct bank-account reads are granted'
       WHEN pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT')
         OR pg_catalog.has_table_privilege('authenticated', c.oid, 'UPDATE')
         OR pg_catalog.has_table_privilege('authenticated', c.oid, 'DELETE')
       THEN 'FAIL: authenticated has direct write privilege'
       ELSE 'PASS: no direct authenticated write privilege' END AS result
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'partner_bank_accounts', 'partner_commission_ledger', 'partner_withdrawals',
    'partner_withdrawal_events', 'partner_commission_holds',
    'partner_commission_hold_releases', 'partner_withdrawal_policy_changes'
  )
ORDER BY c.relname;

-- Data checks are guarded by catalog existence. Only aggregate violation counts are emitted.
DO $verification$
DECLARE
  missing_relations text[];
  missing_columns text[];
  violations bigint;
BEGIN
  SELECT array_agg(name ORDER BY name) INTO missing_relations
  FROM (VALUES
    ('public.partner_invitations'),
    ('public.partners'),
    ('public.invitations'),
    ('public.partner_payment_attributions'),
    ('public.partner_commission_ledger'),
    ('public.partner_commission_holds'),
    ('public.partner_withdrawals')
  ) required(name)
  WHERE pg_catalog.to_regclass(name) IS NULL;

  IF missing_relations IS NOT NULL THEN
    RAISE NOTICE 'SKIP financial and referential data checks; missing relations: %', missing_relations;
    RETURN;
  END IF;

  SELECT array_agg(required.table_name || '.' || required.column_name ORDER BY required.table_name, required.column_name)
  INTO missing_columns
  FROM (VALUES
    ('public.partner_invitations', 'invitation_id'),
    ('public.invitations', 'id'),
    ('public.partner_commission_ledger', 'id'),
    ('public.partner_commission_ledger', 'kind'),
    ('public.partner_commission_ledger', 'amount'),
    ('public.partner_commission_ledger', 'eligible_amount'),
    ('public.partner_commission_ledger', 'rate_bps'),
    ('public.partner_commission_ledger', 'partner_id'),
    ('public.partner_commission_ledger', 'payment_order_id'),
    ('public.partner_commission_ledger', 'reverses_id'),
    ('public.partner_commission_ledger', 'earned_at'),
    ('public.partner_commission_holds', 'credit_id'),
    ('public.partner_commission_holds', 'holding_days'),
    ('public.partner_commission_holds', 'available_at'),
    ('public.partner_withdrawals', 'partner_id'),
    ('public.partner_withdrawals', 'status'),
    ('public.partner_withdrawals', 'requested_amount'),
    ('public.partner_withdrawals', 'fee_amount'),
    ('public.partner_withdrawals', 'net_amount'),
    ('public.partner_withdrawals', 'transfer_reference'),
    ('public.partner_withdrawals', 'completed_at')
  ) required(table_name, column_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = pg_catalog.to_regclass(required.table_name)
      AND a.attname = required.column_name
      AND a.attnum > 0
      AND NOT a.attisdropped
  );

  IF missing_columns IS NOT NULL THEN
    RAISE NOTICE 'SKIP data checks; expected columns are missing: %', missing_columns;
    RETURN;
  END IF;

  EXECUTE $query$
    SELECT count(*)
    FROM public.partner_invitations l
    LEFT JOIN public.invitations i ON i.id = l.invitation_id
    WHERE i.id IS NULL
  $query$ INTO violations;
  RAISE NOTICE '%: partner invitation links without invitations (expected 0)',
    CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END;

  EXECUTE $query$
    SELECT count(*)
    FROM public.partner_commission_ledger credit
    LEFT JOIN public.partner_commission_holds hold ON hold.credit_id = credit.id
    WHERE credit.kind = 'credit'
      AND (hold.credit_id IS NULL
        OR (hold.available_at IS DISTINCT FROM credit.earned_at + hold.holding_days * interval '24 hours'
          AND NOT (hold.holding_days = 0 AND hold.available_at < credit.earned_at)))
  $query$ INTO violations;
  RAISE NOTICE '%: missing or inconsistent credit hold snapshots (expected 0)',
    CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END;

  IF pg_catalog.to_regclass('public.partner_commission_hold_releases') IS NOT NULL THEN
    EXECUTE $query$
      SELECT count(*) FROM public.partner_commission_ledger credit
      JOIN public.partner_commission_holds hold ON hold.credit_id=credit.id
      WHERE credit.kind='credit' AND hold.available_at>statement_timestamp()
        AND NOT EXISTS (SELECT 1 FROM public.partner_commission_ledger r WHERE r.reverses_id=credit.id)
        AND NOT EXISTS (SELECT 1 FROM public.partner_commission_hold_releases x WHERE x.credit_id=credit.id)
    $query$ INTO violations;
    RAISE NOTICE '%: unreversed credits still held after policy change (expected 0)',
      CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END;
  END IF;

  EXECUTE $query$
    SELECT count(*)
    FROM public.partner_commission_ledger reversal
    LEFT JOIN public.partner_commission_ledger credit ON credit.id = reversal.reverses_id
    WHERE reversal.kind = 'reversal'
      AND (credit.id IS NULL OR credit.kind <> 'credit'
        OR reversal.amount <> -credit.amount
        OR reversal.partner_id <> credit.partner_id
        OR reversal.payment_order_id <> credit.payment_order_id)
  $query$ INTO violations;
  RAISE NOTICE '%: reversals not matching original credit snapshots (expected 0)',
    CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END;

  EXECUTE $query$
    SELECT count(*)
    FROM (
      SELECT partner_id
      FROM public.partner_withdrawals
      WHERE status IN ('pending', 'processing')
      GROUP BY partner_id
      HAVING count(*) > 1
    ) duplicate_unresolved
  $query$ INTO violations;
  RAISE NOTICE '%: partners with multiple unresolved withdrawals (expected 0)',
    CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END;

  EXECUTE $query$
    SELECT count(*)
    FROM public.partner_withdrawals
    WHERE net_amount <> requested_amount - fee_amount
       OR (status = 'paid' AND (transfer_reference IS NULL OR completed_at IS NULL))
  $query$ INTO violations;
  RAISE NOTICE '%: invalid withdrawal amount snapshots or paid records (expected 0)',
    CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END;

  EXECUTE $query$
    SELECT count(*)
    FROM public.partner_commission_ledger
    WHERE kind = 'credit'
      AND amount <> (eligible_amount::bigint * rate_bps) / 10000
  $query$ INTO violations;
  RAISE NOTICE '%: commission credits inconsistent with snapshotted rate (expected 0)',
    CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END;
END
$verification$;
COMMIT;
