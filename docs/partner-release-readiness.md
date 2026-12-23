# Cardora Partner: Task 6A release readiness

**Recommendation: NOT READY for production release.**

The isolated Partner, financial, database, and production-browser checks pass.
Two confirmed defects were fixed. Release remains blocked by unresolved legacy
browser acceptance failures and verification that requires the actual staging
configuration, providers, and physical devices. No remote migrations, deployment,
real payments, real bank transfers, or Task 6B work were performed.

## Verification boundary

Database validation used disposable PostgreSQL and task-owned local Supabase
stacks. Production browser validation used a production Next.js build with
controlled Auth, database, and payment responses. Real local Storage validation
used local Supabase Auth, PostgREST, Storage, and PostgreSQL, not mocked Storage.

The unified business journey uses an isolated fixture identity and trusted
database operations, including payment recording and publication fulfillment.
Its simulated payments and payouts are never sent to a production database.
This is not proof of public email signup, email delivery, a real OAuth exchange,
a PayOS provider transaction, or an external bank transfer.

## Readiness matrix

| Area | Result | Evidence or remaining requirement |
| --- | --- | --- |
| Partner application, approval, suspension, single-owner workspace | PASS | Application/database coverage and production desktop/mobile fixtures |
| Customers, business invitations, save/reopen | PASS | Unified database journey and production editor/customer tests |
| Editor inline typing | PASS | Desktop/mobile typing, live bound-name synchronization, save/reopen and cancellation after the caret fix |
| Private uploads and asset ownership | PASS locally | Real local Storage tests and suspended-business classification regression |
| Public account signup and email confirmation | NOT VERIFIED end to end | Local fixture identities and Auth sign-in are verified; real delivery/signup must be checked in staging |
| Google/Facebook OAuth and referral return handling | PASS with fixtures; NOT VERIFIED with providers | Callback/referral regression coverage does not execute either real provider |
| Referral attribution | PASS with fixtures/database | Valid/invalid codes, first touch, 30-day expiration, checkout binding, direct-sale precedence, self-referral and personal exclusion |
| Checkout, pricing, entitlements, publication/republication | PASS locally | Basic/Premium/Luxury application tests, real local database integration and two independent production-browser publications |
| PayOS signatures, duplicate processing and recovery | PASS with controlled inputs | Actual provider credentials, webhook delivery and provider reconciliation remain NOT VERIFIED |
| QR image and account copying | PASS in production Chromium | Structured account copied exactly; contextual toast; equal-width adjacent actions; unchanged desktop/mobile QR bounds; shared 1024 x 1024 PNG with opaque white corner |
| Commissions, reversals, withdrawal accounting | PASS | Exact calculations, snapshots, negative positions, concurrency, recovery and cross-surface equality |
| Bank settings and manual payout lifecycle | PASS locally | Protected string accounts, immutable snapshots, reservation, processing, rejection, cancellation and simulated payout |
| Partner/Admin authorization | PASS for reviewed paths | Server guards, database permissions/RLS and isolation tests; security defect below fixed |
| Vietnamese/English Partner/Admin layouts | PASS in production Chromium | Desktop 1440px and mobile 390px; loading, errors, empty states, masking and actions |
| RSVP, guestbook, publication guest isolation, export | PASS in covered application/database paths | Physical/public staging acceptance still required |
| Legacy guest-management and personal-dashboard browser acceptance | FAIL | 11 investigated failures remain; see below |
| Complete local migration chain | PASS | All 61 migrations installed on an isolated real Supabase stack |
| Actual deployed database and populated-data compatibility | NOT VERIFIED | Run preflight against the actual target and rehearse its backup in isolation |
| Production configuration and recovery monitoring | NOT VERIFIED remotely | Repository configuration/authentication reviewed; deployed values, executions and alerting not observed |
| Physical Safari, Android Chrome and Zalo | NOT VERIFIED | Chromium mobile emulation is not a physical-device substitute |

## Confirmed defects and fixes

### Security

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `supabase/migrations/20261229100000_partner_customers_invitations.sql` | 17 | Cascading draft deletion erased business classification while private assets remained, allowing later suspended-partner restrictions to be bypassed | 9/10 |

**Fixed** in the forward migration
`20270101100000_partner_business_classification_guard.sql`. It replaces the
business-invitation foreign key's `ON DELETE CASCADE` with `ON DELETE RESTRICT`.
The original applied migration remains unchanged. No customer, invitation, or
financial rows are deleted. Regression coverage proves that a deletable business
draft cannot erase its link, the same UUID cannot be recreated as personal, and
suspended asset access remains denied. Business draft deletion is consequently
blocked; no new deletion workflow was introduced.

No other exploitable defect was confirmed by the requested Partner/Admin security
review. This is not a claim that the application has no vulnerabilities.

### Editor correctness

Live commits updated a React-rendered text child while an imperative
`contenteditable` session owned the DOM. React changed the browser's active text
node, reset its caret, and reordered typed characters. `InvitationText` now
freezes its rendered child during that editing session. Synchronous start and
end notifications preserve the imperative lifecycle while other bound text
occurrences still update. No hydration suppression or authorization bypass was
added.

### Test corrections, not business changes

- Gallery capacity now follows `templateAlbumLimit("dear-love")`, rather than an
  obsolete hardcoded 100-image expectation.
- Homepage/demo locale assertions follow the intended application-language
  initialization and independent invitation-language switch.
- Expired unpaid and replaced reservations still reject publication transitions.
  The SQL regression now verifies the intentional later-migration behavior:
  verified-paid expired reservations recover into the correct publication.
- The controlled publication browser test now exercises the QR actions before
  payment completes, supplies a valid pending-status response, and confirms the
  second plan after a conflicting reservation retry.

## Migration dependencies and ordering

Apply only versions actually absent from the target migration history, in
filename order. Do not blindly replay already-applied SQL or assume the target
resembles the local schema.

| Migration | Main dependency and effect |
| --- | --- |
| `20261226100000_partner_foundation.sql` | Supabase Auth and prior administrator authorization; organizations, memberships and application decisions |
| `20261227100000_partner_settings.sql` | Foundation; narrowly scoped settings operation |
| `20261228100000_partner_owner_mvp.sql` | Settings; founding-owner-only authorization, preserving existing membership records |
| `20261229100000_partner_customers_invitations.sql` | Owner MVP plus invitations, publications, payments and Storage prerequisites; explicit business classification and restrictive policies |
| `20261230100000_partner_referrals_commissions.sql` | Business links and trusted payment/publication operations; immutable attribution, ledger and recovery |
| `20261231100000_partner_withdrawals.sql` | Commission ledger; bank accounts, hold snapshots, withdrawal configuration, reservations and audit transitions |
| `20270101100000_partner_business_classification_guard.sql` | Business-link foreign key; additive forward repair preserving classification |
| `20270104100000_partner_immediate_withdrawals.sql` | Immutable early releases of unreversed holds; zero-day new snapshots and fixed zero-fee, positive-amount policy |
| `20270106100000_admin_withdrawal_receipts.sql` | Private Admin-only payout receipts, immutable paid evidence and receipt-backed confirmation; preserves historical references |

Important earlier prerequisites reviewed include:

- Invitation foundation `20261209000000`, guest management `20261209010000`,
  RSVP/rate-limit changes including `20261210090000`, and administrator
  authorization `20261214150000`.
- Payment foundation `20261211100000` and subsequent preparation, verification,
  protected-asset and entitlement operations.
- Publications `20261219100000`, pending operations `20261219120000`, identity
  backfill `20261219160000`, trusted registration `20261219190000`, and deletion
  claims `20261219200000`.
- Asset cleanup `20261220100000`, atomic paid fulfillment `20261220110000`,
  publication checkout `20261221100000`, specific updates `20261221110000`,
  public routing `20261221120000`, and guest isolation `20261222120000`.
- Paid-publication recovery after expiration `20261223100000`, RSVP ceremony
  configuration `20261224100000`, and payment transfer details
  `20261225100000`.

Existing personal invitations are not automatically classified as business
invitations. Legacy organizations/memberships are preserved; ambiguous owners
fail closed. Financial history is retained rather than rewritten or deleted.
Earlier publication backfills can fail on malformed legacy published records;
local fixture success does not establish compatibility with actual customer
data. Review anomalies in an isolated backup, not by deleting production rows.

DDL changes on populated public/Storage tables and financial backfills can wait
for locks. No financial lock-order cycle was confirmed, but a live workload was
not reproduced. Use a maintenance window, bounded lock waits, backups and a
reviewed migration plan. Treat timeout/constraint failures as a stop condition.

### Read-only scripts

- Preflight: `supabase/verification/partner_release_preflight.sql`
- Post-migration: `supabase/verification/partner_release_postmigration.sql`

Both use explicit read-only transactions. They report catalogs, object names,
permissions and aggregate invariants, not bank accounts or customer contents.
They safely report missing objects rather than dereferencing absent tables.

Run through an independently supplied operator connection:

```sh
psql -X -v ON_ERROR_STOP=1 -f supabase/verification/partner_release_preflight.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/verification/partner_release_postmigration.sql
```

Supply the connection securely; do not put secrets into shared logs. **Review
every `BLOCK`/`FAIL` result and notice: `ON_ERROR_STOP` alone does not interpret
reported result strings.** Already-installed objects require migration-history
comparison, not removal. An existing CASCADE business FK requires the forward
guard before Partner access resumes. Compare all repository versions with actual
history, including earlier unapplied migrations.

Checks cover prerequisites, exact routine signatures, security-definer settings,
execution grants, RLS/restrictive policies, financial unique indexes, the business
FK, lock waits and financial invariants. Both scripts passed on the populated
disposable PostgreSQL fixture and the real local 61-migration Supabase stack.
The scripts do not substitute for a target-data backup rehearsal.

## Financial consistency

Money is integer VND. Commission credit is
`floor(eligible_amount_vnd * rate_bps / 10000)`; default rate is 3000 basis points.
Attribution and rate are snapshotted at trusted checkout. Credits require verified
payment and completed publication fulfillment. Earning time is `fulfilled_at`,
not the provider's payment timestamp. No retroactive referral/rate reassignment
or automatic historical commission fabrication is performed.

| Balance | Authoritative formula |
| --- | --- |
| Gross earned | Sum of positive commission credits |
| Reversed | Absolute sum of compensating reversal entries |
| Net earned | Gross earned minus reversed |
| Holding | Unreversed, unreleased credits whose snapshotted maturity is still in the future |
| Reserved | Gross requested amounts of pending and processing withdrawals |
| Paid | Gross requested amounts of paid withdrawals, including snapshotted fees |
| Available | Net earned minus holding minus reserved minus paid |

There is no independently editable wallet. Negative balances remain signed.
Reversing a held credit reduces both net and holding, without taking mature funds
twice. Reversals after paid withdrawals retain deficits and block new requests.
Overview, commissions, withdrawals and administrator accounting use the same
projection; related mutations invalidate cached paths and refresh clients.

The forward immediate-withdrawal migration records a separate immutable release
for every still-held, unreversed credit. Original holds, earning timestamps,
ledger rows, reservations, bank snapshots, historical fees and completed
payouts remain unchanged. New credits receive zero-day hold snapshots. Settings
are fixed to a 1 VND minimum (positive whole VND), zero fee and zero holding
days; the old settings mutation is no longer available. There is no payout-day
schedule. Manual review and payout confirmation remain required, and the
48-hour message promises a response, not completion of a transfer.

Review the migration and rehearse it against a representative backup before
applying it through the normal approved process. It takes exclusive locks on the
ledger, withdrawals, settings and hold snapshots during cutover; plan an
appropriate maintenance window and monitor for lock waits. Deploy the application
only after the migration: it fails closed if the old settings are still returned.
The read-only postmigration verification script recognizes both the historical
settings grant and the disabled post-policy grant.

### Locking and idempotency

`lock_partner_finances` supplies a shared per-partner transaction advisory lock
for credits, reversals, bank changes and withdrawal mutations. Trusted operations
repeat founding-owner/admin checks and calculate balances in the database.
Concurrent creation and ledger changes cannot rely on stale client balances.

Unique constraints protect one credit per payment, compensating reversal
identities, one unresolved withdrawal, partner-scoped request idempotency and
transfer-reference reuse. Same-key/same-amount retries return the original
request; mismatched retries fail. Paid transitions cannot be replayed to consume
funds twice. Bank and configuration snapshots are immutable for existing requests.

### Withdrawal states and suspension

| From | To | Authority and safeguards |
| --- | --- | --- |
| Pending | Cancelled | Owning partner, before processing; reservation released through terminal state |
| Pending | Processing | Authorized administrator; revalidate active status and backing funds; no payout recorded |
| Pending | Rejected | Authorized administrator; recorded reason; reservation released |
| Processing | Paid | Authorized administrator confirms external transfer and supplies a receipt image; reconciliation acknowledgement when required |
| Processing | Rejected | Explicit no-transfer confirmation and reason; do not release money that may already have left the bank |
| Paid / Rejected / Cancelled | None | Terminal through normal application operations |

Suspension blocks new requests and normal processing approval. A processing
request is not silently cancelled on suspension or reversal: its reservation
remains, reconciliation is flagged, and an administrator must determine whether
money was transferred. Risky payment confirmation needs explicit acknowledgement,
reason and receipt. If no transfer occurred, use the protected rejection path.
Paid history and negative positions remain intact. The application cannot verify
bank ownership or the truth of an external transfer.

The receipt migration must be reviewed and applied before deploying the receipt
workflow. New payouts require a JPG, PNG or WebP image up to 5 MB; historical
paid withdrawals retain their original references without requiring a receipt.
Only administrators can request short-lived signed links. Confirmed receipt
objects cannot be overwritten or deleted. Failed or abandoned uploads are not
automatically removed; any manual cleanup must exclude confirmed receipts.

### Unified isolated journey

The fixture applies/approves a partner, creates a customer and business
invitation, saves/reopens content and an authorized asset reference, and prepares
three Luxury publications. Payment recording and fulfillment are each replayed
to verify idempotency; public snapshots and exact commissions are checked.

This is the historical pre-policy regression. Each 349,000 VND publication earns 104,700 VND. The first retains its seven-day
hold; an isolated settings change makes only subsequent fixture credits mature.
Gross/net earned becomes 314,100 VND, holding 104,700 VND and available
209,400 VND. A string bank account with leading zeros is snapshotted into a
200,000 VND request. Reservation, retry, processing and simulated paid confirmation
are verified, leaving 9,400 VND available, zero reserved and 200,000 VND paid.
History and all financial surfaces are compared.

## Validation results

Counts below describe separate commands; overlapping subsets must not be summed.

| Validation | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| Normal production `npm run build` | PASS |
| Isolated production webpack build used by browsers | PASS |
| Focused release/Partner ESLint | PASS |
| Serial `tests/*.test.mjs` | 525 tests: 508 passed, 17 opt-in skipped, 0 failed |
| Dedicated complete-chain Partner PostgreSQL suite | 27 passed, 0 skipped/failed |
| Real local Storage plus checkout/entitlement database batch | 15 passed, 0 skipped/failed |
| Cutoff-schema legacy Storage backfill | 1 passed with real local Storage |
| Atomic-paid fulfillment file against the full local stack | 8 passed, including its remaining gated integration; 0 skipped/failed |
| Production Partner/Admin and controlled QR/publication browser suite | 23 passed, 0 failed |
| Broader production personal/editor/auth browser suite | 129 cases: 118 passed, 11 failed |
| Targeted desktop/mobile caret regression | 2 passed |
| Android-style touch/scroll boundary regression at expected production port | 1 passed |
| Read-only preflight/post-migration scripts | No FAIL/BLOCK on populated local full chains |

The generic Node run intentionally omits credentials for opt-in integrations.
Fifteen skipped cases were rerun against the full local Supabase stack, one
legacy-backfill case against an isolated cutoff schema, and the remaining
atomic-paid fulfillment integration against the full local stack. Thus all 17
opt-in integration cases have separate passing evidence.
No blanket skip was introduced for a failing financial or Storage test.

### Remaining browser failures

Two `guest-management.spec.ts` cases expect the former manual Add/Edit/Delete
guest interface. Current pre-existing `GuestDashboard` is publication-scoped,
read-only RSVP management/export and has no Add guest button.

Nine `invitations-dashboard.spec.ts` cases use superseded menu text,
single-invitation published-card fixtures and associated lifecycle/layout
expectations. The current dashboard renders drafts and explicit publication
cards; legacy published rows without publication fixtures do not satisfy that
architecture.

These are investigated acceptance/test drift, not evidence that the new Partner
financial model failed. They remain failures, not silently converted to passes.
Task 6A does not restore superseded guest features or weaken multiple-publication
logic. Before release, reconcile the expected product behavior and update
fixtures/assertions accordingly, or document an explicit acceptance decision
with current guest/export/dashboard coverage. Full regression acceptance is not
green today.

## Production configuration

| Configuration | Required production verification |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Correct target project and reachable HTTPS |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Same project; public key only |
| `SUPABASE_SERVICE_ROLE_KEY` | Correct project, server-only; never client-exposed |
| `APP_BASE_URL` | Canonical production HTTPS origin, matching redirect/public link behavior |
| Google/Facebook | Enabled Supabase providers; provider callback to Supabase Auth; allowed application `/auth/callback` redirects |
| Email confirmation | Allowed `/auth/confirm` redirect, delivery and confirmation behavior |
| `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` | Server-only matching provider account; webhook endpoint and signatures verified in controlled staging |
| `CRON_SECRET` | Strong server-only secret; deployed bearer authorization and recovery execution checked |

Local environment variable names were checked without displaying values. Actual
Vercel/project values and provider settings were not inspected or changed.

`vercel.json` configures `/api/cron/payment-recovery` at `0 2 * * *` UTC:
09:00 Vietnam daily. The endpoint authenticates `Bearer CRON_SECRET` using a
constant-time digest comparison, rejects unauthorized calls, and fails explicitly
when configuration/recovery fails. It runs payment recovery and commission
reconciliation, with bounded batches and durable commission retry state.

A configured schedule is not proof of execution or monitoring. In staging verify
authorized execution, unauthorized rejection, missing-secret failure and retry
recovery. Alert on HTTP failures, failed recovery counts, oldest backlog age and
repeated failures; check daily batch throughput against order volume. Deployed
cron execution, alert ownership and monitoring are NOT VERIFIED.

## Manual staging checklist

1. Use an isolated staging project with controlled provider fixtures. Rehearse the
   actual target backup and migration history. Review all preflight output and
   establish a verified administrator with existing database authorization.
2. Register an ordinary personal account, confirm email, sign out/in, then test
   real Google and Facebook sign-in/return redirects. Verify first-touch referral
   persistence across these paths without trusting arbitrary callback values.
3. Apply, approve, add a customer and create a business invitation. Confirm
   pending/rejected/suspended and cross-partner direct API/database denial.
4. Edit names sequentially, upload authorized images/music, save/reopen and
   verify asset privacy. Confirm personal and business dashboards stay separate.
5. Exercise Basic/Premium/Luxury and bilingual restrictions, changed plans,
   resumed pending orders, duplicate webhooks, publication, independent additional
   publications, upgrades, republication and expiration using controlled payment
   inputs only. Never seed mock paid commissions into production.
6. On physical iOS Safari, Android Chrome and Zalo, check QR size, side-by-side
   actions, PNG saving/sharing, clipboard fallback and check/toast feedback.
   Check small-screen dialog scrolling and return from a banking app without
   duplicate order creation. Cancel native sharing and test unavailable clipboard.
7. Verify exact credit/rate snapshots, maturity, reversals and recovery. Compare
   all four financial surfaces before/after mutations; test concurrency and
   negative positions.
8. Save a leading-zero bank account, verify masking/unverified wording, request
   the minimum and maximum, retry the same request and update the account after
   reservation. Confirm the request retains its original bank/config snapshots.
9. Process/reject/cancel appropriately. Confirm a simulated external transfer
   only in isolated staging, record a unique reference and verify immutable paid
   history. Test reversal/suspension during processing and explicit reconciliation.
10. Resolve legacy guest/dashboard acceptance. Exercise current publication-scoped
    RSVP, guestbook, filtering/export, public invitation and personal My Invitations.
11. Verify bilingual desktop/mobile navigation, error/loading/empty states,
    financial formatting, history, modals, overflow, copy feedback and scroll.
12. Verify deployed recovery authentication, successful executions, monitored
    failures/backlogs and the read-only post-migration results.

## Deployment and rollback strategy

1. Do not deploy from this review automatically. Obtain a database backup and
   confirm restore capability, migration history, target grants/configuration and
   populated-data rehearsal.
2. Preserve existing personal payment/publication records. Schedule a migration
   window and temporarily prevent Partner financial activity while schema and
   application are inconsistent. Keep the security guard in the same reviewed
   batch; do not expose Partner access with the old CASCADE link.
3. Apply only unapplied prerequisites, then Partner migrations in order, then the
   forward guard. Stop on errors or lock timeouts. Do not remove data to make
   constraints pass.
4. Run post-migration checks and compare old personal application behavior against
   the migrated schema. Deploy the matching application only after those checks.
   Enable Partner access after smoke tests, provider/configuration checks and
   operational monitoring are accepted.
5. If application rollout fails, roll back application code to a schema-compatible
   verified build and keep Partner operations unavailable until repaired.
   **Do not roll back by dropping financial tables, deleting ledger/history,
   releasing processing reservations blindly or restoring the insecure FK.**
   Use reviewed forward repairs; restore a database backup only under an explicit
   incident plan accounting for any subsequent real payments/transfers.

Compatibility with the actually deployed application remains NOT VERIFIED.
Local full-chain compatibility tests cannot establish its version, target schema
or live traffic behavior.

## Modified files in Task 6A

Earlier Tasks 1-5 remain uncommitted; this list identifies the additional review
changes rather than claiming all worktree changes originated in Task 6A.

- `supabase/migrations/20270101100000_partner_business_classification_guard.sql`
- `supabase/verification/partner_release_preflight.sql`
- `supabase/verification/partner_release_postmigration.sql`
- `src/components/wedding/InvitationText.tsx`
- `src/components/atelier/text-selection.ts`
- `tests/fixtures/partner-release-workflow.mjs`
- `tests/partner-foundation-postgres.test.mjs`
- `tests/partner-customers.test.mjs`
- `tests/editor-images.spec.ts`
- `tests/homepage-localization.spec.ts`
- `tests/independent-publication-ui.spec.ts`
- `tests/publication-slug-transition-postgres.test.mjs`
- `docs/partner-release-readiness.md`
- `README.md`

## Remaining blockers and risks

Release blockers are the 11 unresolved legacy browser acceptance failures,
unknown actual target migration/data compatibility, real signup/OAuth/PayOS
staging verification, physical mobile browser checks and unverified deployed
recovery monitoring.

Manual bank ownership and transfer confirmation are external operational trust
boundaries, not verified financial integrations. Larger histories and recovery
backlogs need capacity review. No automated transfers, automatic refund
detection, tax withholding, multiple bank accounts/currencies, employees or tiers
were added. Negative accounting positions require manual business resolution.

**Task 6A stops here. Task 6B has not been started.**
