-- Read-only release preflight. Safe to run before partner tables exist.
-- Emits object names and catalog metadata only; does not read customer or bank data.
BEGIN READ ONLY;

WITH expected_prerequisites(schema_name, object_name) AS (
  VALUES
    ('auth', 'users'),
    ('public', 'cardora_admins'),
    ('public', 'invitations'),
    ('public', 'payment_orders'),
    ('public', 'payment_preparations'),
    ('public', 'payment_events'),
    ('public', 'invitation_publications'),
    ('public', 'invitation_publication_entitlements'),
    ('public', 'invitation_published_assets'),
    ('public', 'pending_publication_operations'),
    ('public', 'invitation_rsvps'),
    ('storage', 'objects')
)
SELECT
  'prerequisite' AS check_group,
  e.schema_name || '.' || e.object_name AS object_name,
  (c.oid IS NOT NULL) AS exists_now,
  CASE WHEN c.oid IS NULL THEN 'BLOCK: required by partner migration chain'
       ELSE 'present' END AS result,
  c.relkind,
  c.relrowsecurity AS rls_enabled,
  c.reltuples::bigint AS estimated_rows
FROM expected_prerequisites e
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = e.schema_name
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = e.object_name
ORDER BY e.schema_name, e.object_name;

WITH partner_objects(object_name) AS (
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
  'migration_collision' AS check_group,
  'public.' || e.object_name AS object_name,
  (c.oid IS NOT NULL) AS exists_now,
  CASE WHEN c.oid IS NULL THEN 'not installed'
       ELSE 'already exists: inspect migration history before deploying' END AS result,
  c.relkind,
  c.relrowsecurity AS rls_enabled,
  c.reltuples::bigint AS estimated_rows
FROM partner_objects e
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = e.object_name
ORDER BY e.object_name;

SELECT
  'role' AS check_group,
  r.role_name AS object_name,
  (p.oid IS NOT NULL) AS exists_now,
  CASE WHEN p.oid IS NULL THEN 'BLOCK: expected Supabase role absent' ELSE 'present' END AS result
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS r(role_name)
LEFT JOIN pg_catalog.pg_roles p ON p.rolname = r.role_name
ORDER BY r.role_name;

WITH expected(signature) AS (
  VALUES
    ('is_cardora_admin()'),
    ('republish_wedding_invitation(uuid,uuid,text,jsonb,text[],timestamptz,timestamptz,text)'),
    ('update_invitation_publication_snapshot(uuid,uuid,uuid,timestamptz,jsonb,text)'),
    ('unpublish_wedding_invitation(uuid)'),
    ('record_verified_payment(bigint,text,integer,timestamptz,text)')
)
SELECT
  'prior-migration-function' AS check_group,
  'public.' || expected.signature AS object_name,
  routine IS NOT NULL AS exists_now,
  CASE WHEN routine IS NULL THEN 'BLOCK: prerequisite signature absent' ELSE 'present' END AS result
FROM expected
CROSS JOIN LATERAL (
  SELECT pg_catalog.to_regprocedure('public.' || expected.signature) AS routine
) resolved
ORDER BY expected.signature;

SELECT
  'prior-migration-helper' AS check_group,
  helper.signature AS object_name,
  pg_catalog.to_regprocedure(helper.signature) IS NOT NULL AS exists_now,
  CASE WHEN pg_catalog.to_regprocedure(helper.signature) IS NULL
       THEN 'BLOCK: prerequisite Supabase helper absent' ELSE 'present' END AS result
FROM (VALUES ('auth.uid()'), ('auth.role()'), ('storage.foldername(text)')) helper(signature)
ORDER BY helper.signature;

-- Inventory repository migrations older than the partner batch against the
-- Supabase migration ledger. If the ledger is unavailable, catalog checks
-- above still work; confirm the applied migration list through the normal
-- deployment tooling before proceeding.
DO $migration_inventory$
DECLARE
  expected_versions text[] := ARRAY[
    '20261209000000','20261209010000','20261209020000','20261209030000',
    '20261209040000','20261209050000','20261209060000','20261209070000',
    '20261209080000','20261210090000','20261211100000','20261211110000',
    '20261211120000','20261211130000','20261211140000','20261211150000',
    '20261211160000','20261211170000','20261211180000','20261211190000',
    '20261211200000','20261214110000','20261214120000','20261214150000',
    '20261214160000','20261214170000','20261214180000','20261214190000',
    '20261214200000','20261217090000','20261217100000','20261217103000',
    '20261217110000','20261218100000','20261219100000','20261219110000',
    '20261219120000','20261219130000','20261219140000','20261219150000',
    '20261219160000','20261219170000','20261219180000','20261219190000',
    '20261219200000','20261220100000','20261220110000','20261221100000',
    '20261221110000','20261221120000','20261222120000','20261223100000',
    '20261224100000','20261225100000'
  ];
  missing_versions text[];
BEGIN
  IF pg_catalog.to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
    RAISE NOTICE 'Migration ledger unavailable; verify all repository migrations before 20261226 through deployment tooling.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = pg_catalog.to_regclass('supabase_migrations.schema_migrations')
      AND attname = 'version' AND attnum > 0 AND NOT attisdropped
  ) THEN
    RAISE NOTICE 'Migration ledger has no version column; verify migration history through deployment tooling.';
    RETURN;
  END IF;

  EXECUTE $query$
    SELECT coalesce(array_agg(expected.version ORDER BY expected.version), ARRAY[]::text[])
    FROM unnest($1::text[]) AS expected(version)
    WHERE NOT EXISTS (
      SELECT 1 FROM supabase_migrations.schema_migrations applied
      WHERE applied.version::text = expected.version
    )
  $query$ INTO missing_versions USING expected_versions;

  IF cardinality(missing_versions) = 0 THEN
    RAISE NOTICE 'PASS: all 54 repository migrations preceding 20261226 are recorded applied.';
  ELSE
    RAISE NOTICE 'BLOCK: earlier repository migration versions not recorded applied: %', missing_versions;
  END IF;
END
$migration_inventory$;

-- Explicitly verify the business-classification FK action if the table is already present.
SELECT
  'business-classification-fk' AS check_group,
  'public.partner_invitations.invitation_id -> public.invitations.id' AS object_name,
  CASE WHEN c.oid IS NULL THEN NULL ELSE c.confdeltype = 'r' END AS restricts_delete,
  CASE WHEN t.relid IS NULL THEN 'not installed yet'
       WHEN c.oid IS NULL THEN 'BLOCK: expected FK missing'
       WHEN c.confdeltype = 'r' THEN 'PASS: ON DELETE RESTRICT'
       ELSE 'BLOCK: run 20270101100000 forward guard in this migration batch before partner access; do not delete invitations' END AS result
FROM (SELECT pg_catalog.to_regclass('public.partner_invitations') AS relid) t
LEFT JOIN pg_catalog.pg_constraint c
  ON c.conrelid = t.relid AND c.conname = 'partner_invitations_invitation_id_fkey'
  AND c.contype = 'f';

-- A non-blocking snapshot of existing lock waits; query text and parameter values are omitted.
SELECT
  'active-lock-wait' AS check_group,
  COALESCE(waiter.application_name, '<unnamed>') AS object_name,
  waiter.pid AS waiting_pid,
  waiter.wait_event_type,
  waiter.wait_event,
  COALESCE(blocker.blocker_pids, ARRAY[]::integer[]) AS blocking_pids
FROM pg_catalog.pg_stat_activity waiter
LEFT JOIN LATERAL (
  SELECT pg_catalog.pg_blocking_pids(waiter.pid) AS blocker_pids
) blocker ON true
WHERE waiter.wait_event_type = 'Lock'
  AND waiter.pid <> pg_catalog.pg_backend_pid()
ORDER BY waiter.pid;
COMMIT;
