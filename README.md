# Cardora

Cardora is a digital invitation platform for meaningful occasions and personalized memories. It currently focuses on wedding invitations and is built with Next.js App Router, React, strict TypeScript, Tailwind CSS, Motion and Lucide React. The visual editor uses Zustand with Immer, dnd-kit for layer ordering, and react-moveable for canvas gestures.

The Cardora identity pairs an envelope-and-heart mark with a lowercase serif wordmark. Its brand palette is champagne gold `#A58A60`, ivory cream `#F7F3EB`, forest green `#263E35`, dusty pink `#E8C5C5` and dark text `#40372C`. The storefront retains its existing wedding-demo styling, Playfair Display editorial headings, Be Vietnam Pro interface text and Vietnamese-compatible Dancing Script. CineLove's public product journeys informed discovery, personalization and proposed upgrades; no source code, branding, proprietary assets or template designs were copied.

The invitation experience includes a development-only publishing preview and server-backed RSVP for published invitations. Production checkout uses payOS and automatically fulfills confirmed payments; deployment requires the configuration and operational checks below.

## Run locally

Use Node.js 22 LTS and npm.

```bash
npm ci
npm run dev
```

Open http://localhost:3000.

### Official production domain rollout

Set **both** `APP_BASE_URL=https://cardora.vn` and
`NEXT_PUBLIC_SITE_URL=https://cardora.vn` in **Vercel Production** before building.
The public value is bundled into browser code; changing it requires a new build.
Keep existing Supabase/PayOS keys and `CRON_SECRET` unchanged. `.env.example`
contains placeholders only. Locally set both origins to `http://localhost:3000`.
For Vercel Preview, omit both overrides to use `VERCEL_URL`, or explicitly set
both to the approved deployment URL; do not inherit Production values into Preview.

`site-metadata.ts` centralizes SEO, social images, new payment callbacks and
referrals. Browser invitation/demo shares canonicalize the official/www/legacy
production origins while retaining local/preview origins. Configured values must
be origins without credentials, paths, queries or fragments. Sensitive generated
URLs never use Host/forwarded-host headers. Same-origin API checks remain strict.
Keep the legacy deployment serving existing URLs; no customer data, slugs,
snapshots, entitlements or stored payment links are rewritten.

Manual external configuration (no changes are performed automatically):

1. **Vercel:** preserve `cardora.vn` on this project, the existing www-to-apex 308,
   and `cardora-brown.vercel.app`. Do not force legacy auth/payment callbacks
   across domains. Prepare Production-only environment values and deploy after
   approval and database preflight review.
2. **Supabase Auth → URL Configuration:** set Site URL to `https://cardora.vn`.
   Allow `https://cardora.vn/auth/callback`, `https://cardora.vn/auth/confirm`,
   `https://cardora-brown.vercel.app/auth/callback`, and
   `https://cardora-brown.vercel.app/auth/confirm`. Retain existing necessary local
   callback URLs and explicitly allow approved preview callbacks, without broad
   production wildcards. Authentication callbacks intentionally use the initiating
   browser origin: PKCE verifier and session cookies are domain-scoped. Users may
   need to sign in again on the official domain; sessions are not transferred.
3. **Supabase email templates:** preserve token-hash links to `/auth/confirm`.
   For canonical confirmation use
   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`.
   For recovery use
   `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`
   (the recovery RedirectTo has no query). If confirmation must preserve the
   supplied `next` query, retain the existing correct query-appending template;
   do not blindly append a second `?`. Review templates before editing and keep
   old emailed links supported.
4. **Google OAuth:** keep the exact Supabase project
   `https://<project-ref>.supabase.co/auth/v1/callback` as the authorized redirect
   URI, not Cardora's `/auth/callback`. Add `https://cardora.vn` to authorized
   JavaScript origins where used and `cardora.vn` to consent-screen domains.
   Update homepage/privacy/terms links to valid official-domain pages; retain
   legacy entries needed by existing journeys.
5. **Facebook Login:** keep the exact Supabase provider callback in Valid OAuth
   Redirect URIs. Add `cardora.vn` to App Domains and set Site URL to
   `https://cardora.vn/`. Retain required legacy configuration and use valid
   existing privacy/data-deletion URLs.
6. **PayOS:** after the approved deployment is reachable, manually switch the
   webhook to `https://cardora.vn/api/payments/webhook`. Keep signature checks and
   keys unchanged. New return/cancel URLs use `https://cardora.vn/`; existing
   pending orders reuse stored provider links without regeneration. Keep the
   legacy webhook endpoint available for in-flight callbacks.

Deployment order: export/review `scripts/sql/final_production_preflight.sql`;
obtain approval; prepare callback allowlists and Production environment values;
deploy; smoke-test; manually switch PayOS webhook; monitor both domains.
This domain change requires no migration. Both RSVP migrations are already
effectively present in production and must not be replayed.

Smoke-test www's 308; existing invitations on both domains; RSVP/guestbook;
photos/music/QR gifts/bilingual mode; email/Google/Facebook login and
confirmation/recovery on both domains; copied invitation/referral URLs;
canonical/sitemap/robots and all-template OG images; authorized pending/new
payment and upgrade flows, webhook replay, and publication-specific fulfillment.
Do not create production guest/payment test records without authorization.

Rollback restores the prior approved Vercel deployment **and** environment
values, plus the previous PayOS webhook setting if changed. Retain both domains
and callback allowlists. Never roll back customer data or rewrite orders.
Third-party preview caches may need a Facebook/Zalo rescrape where supported.

### Publication-scoped RSVP deployment

Before applying production migrations, compare the repository's migration
versions with the target project's recorded history:

```sql
select version from supabase_migrations.schema_migrations order by version;
```

Apply only missing migrations, in version order, after checking their prerequisites.
A local filename alone does not establish that a migration is pending remotely.
Do not deploy until the target project's migration history has been verified.
If `20270104100000_partner_immediate_withdrawals.sql` is pending, apply its entire
file in one transaction: its top-level `LOCK TABLE` requires a transaction block.
Do not alter previously applied migration files.

Apply `supabase/migrations/20261224140000_publication_rsvp_resolution.sql` after
`20261224100000_rsvp_ceremony_configuration.sql`, before deploying the updated
application. The migration replaces functions only; it does not rewrite or delete
RSVP records, publications, entitlements, or payments. Apply the exact file to the
intended Supabase project with the SQL editor, or using a securely configured
`PGSERVICE` connection:

```bash
psql -X -v ON_ERROR_STOP=1 --single-transaction \
  -f supabase/migrations/20261224140000_publication_rsvp_resolution.sql
```

RSVP submission resolves the public slug through `get_published_invitation`
inside the locked publication transaction. An optional publication ID must match
that slug. Legacy payment entitlements intentionally have a null `publication_id`;
the public resolver handles them without borrowing entitlements from independent
publications. Basic plans and disabled RSVP sections remain blocked. Old RSVP RPC
signatures delegate to the same resolver for compatibility. Only the trusted
server can invoke submission; anonymous guests use `/api/rsvp`, with existing
origin checks and rate limits. Dashboard statistics and exports filter the exact
publication ID. The existing XLSX export remains the default; `format=csv` selects
a UTF-8 CSV export with the same ownership and publication filters.

The old application can still submit through its original RPC signatures after
this migration. Until the application update is deployed, it maps the new
expired, disabled, and deadline error codes to its generic temporary-error message.
The updated API provides the specific localized errors; neither version bypasses
publication availability or entitlement validation.

Regression checks:

```bash
TMPDIR=/tmp node --experimental-strip-types --test \
  tests/publication-guest-isolation-api.test.mjs \
  tests/publication-guest-isolation-postgres.test.mjs \
  tests/rsvp-rate-limit-postgres.test.mjs tests/wedding-rsvp.test.mjs
npm run typecheck
npm run build
```

For the real browser test, use a disposable local Supabase stack migrated through
the RSVP fix and configure the build and server with that stack's URL and keys.
Set `CARDORA_RSVP_LOCAL_SUPABASE_WORKDIR` to its CLI workdir, then run
`npx playwright test tests/rsvp-publication-local.spec.ts`. This test creates local
Auth accounts and paid fixture records, submits anonymous RSVPs through the public
page, and reads the correct dashboard and export under the authenticated owner.
Never run it against production or a shared database.

After deployment, open the affected `/w/dinh-quan-ngoc-anh` URL in an incognito
window, submit an authorized test RSVP, confirm “Cảm ơn bạn đã gửi lời hồi đáp!”,
and select that publication in the owner's guest dashboard. Verify the response,
guest count, and export, and confirm another publication does not include it.
Existing customers do not need to pay again or republish for this fix.

### Brand favicon assets

The official C-and-sparkle icon is derived from
`public/brand/cardora-icon-source.png` (the supplied artwork), not the header
wordmark. Regenerate PNG sizes and the multi-size ICO using
`node scripts/generate-brand-icons.mjs`. Root metadata uses fixed `v=3` cache
versions for conventional filenames and versioned `cardora-icon-v3-*` PNGs.
There is no PWA manifest or service worker; 192px and 512px assets are available
without introducing installability. An SVG is deliberately omitted because the
source is raster and substituting a font glyph or approximate tracing would
change the C. Social images remain independently configured.

The homepage and general marketing fallback use
`public/images/social/cardora-homepage-v2.jpg`, a 1200 × 630 optimized JPEG
showcasing Hỷ Sự, Moonlit Garden, and Dear Love in phone mockups. Metadata uses
the fixed HTTPS URL `https://cardora.vn/images/social/cardora-homepage-v2.jpg`,
including image dimensions, MIME type, alt text, secure URL, and a large Twitter
card. Template-specific images and personalized `/w/` social-image routes remain
independent. Use a new filename for future revisions to avoid stale crawler caches.

### Organic search rollout

Cardora's searchable marketing content uses the existing `siteOrigin`, sitemap
and metadata infrastructure. Set `APP_BASE_URL` and `NEXT_PUBLIC_SITE_URL` to
`https://cardora.vn` for the production build. Preview deployments are noindex.
The root metadata defaults to noindex; intended marketing pages explicitly opt
in. Published `/w/` invitations retain their personalized social previews but
are noindex and omitted from the sitemap. Do not block `/w/` in robots.txt:
Google needs to fetch the page to see noindex, and social crawlers need its metadata.

| Page | Primary intent |
| --- | --- |
| `/` | Thiệp mời online |
| `/thiep-cuoi-online` | Thiệp cưới online; tạo thiệp cưới online |
| `/thiep-cuoi-song-ngu` | Thiệp cưới online song ngữ |
| `/thiep-cuoi-online-co-nhac` | Thiệp cưới online có nhạc |
| `/thiep-cuoi-online-rsvp` | Thiệp cưới online có xác nhận tham dự |
| `/templates` | Browse and compare wedding invitation designs |
| `/templates/[slug]` | Named template and its particular style |
| `/pricing` | Publishing prices and plan comparison |
| `/cam-nang` and its six articles | Practical how-to and planning questions |

Birthday and reunion landing pages are deliberately deferred: the current
product has wedding-specific templates and publishing flows. Do not advertise
those categories as available until dedicated products exist. Editorial content
is intentionally Vietnamese, marked `lang="vi"`; existing application and
invitation language controls remain intact. Maintain descriptions and guides
when product capabilities or package prices change.

Manual Google Search Console steps after an approved deployment:

1. Add a Domain property for `cardora.vn` and complete Google's DNS TXT verification
   with your DNS provider. Do not put verification credentials in source code.
2. Submit `https://cardora.vn/sitemap.xml`. Inspect the homepage, four landing pages,
   guide hub, articles and sample template pages; confirm the live canonical,
   successful fetch and indexing eligibility, then request indexing where needed.
3. Confirm personalized invitations and private routes are excluded. Pages already
   indexed may take time to disappear after Google observes noindex; use Search
   Console's temporary removal tool only if an urgent privacy removal is needed.
4. Monitor Page indexing for duplicate canonicals and exclusions, and Performance
   by Vietnamese queries and landing page. Canonical tags are signals, not a
   guaranteed selection; check whether Google chooses `cardora.vn` over legacy URLs.
5. Review clicks and invitation creation/publication conversion through existing
   reporting. No new analytics or consent mechanism is added by this change.

Local checks cannot confirm Google indexing, real production HTTP responses,
search impressions or ranking. Content, crawlability and internal linking improve
eligibility and relevance; they do not guarantee a search position. Keep improving
guides from real customer questions rather than publishing keyword-only variants.

### Application and invitation languages

Public marketing pages share a floating support widget and footer contact links.
Configure `NEXT_PUBLIC_CONTACT_ZALO_PHONE` and `NEXT_PUBLIC_CONTACT_HOTLINE` with
phone numbers, `NEXT_PUBLIC_CONTACT_MESSENGER_URL` with
`https://m.me/{pageUsername}`, and `NEXT_PUBLIC_CONTACT_FACEBOOK_URL` with an
HTTPS Facebook page URL. Empty values hide individual links; invalid nonempty
values report configuration errors. Rebuild after changing these public variables.
The floating widget excludes Facebook's page link (available in the footer) and
is limited to `/`, `/templates`, template details, and `/pricing`. It hides while
marketing dialogs or mobile navigation are open and reserves space for back-to-top.
Floating contacts use staggered six-second attention cycles with short blue/burgundy
ripples and icon motion. Hover or keyboard focus pauses these cues; reduced-motion
preferences disable the entrance, attention motion, and transform feedback.

The Eternity uses the existing self-hosted Vietnamese Cormorant Garamond faces
at medium weight for headings and couple names, Lora Italic for short section
subtitles, and Be Vietnam Pro for body text and controls. Its responsive type
scale is scoped to Eternity (including the gift dialog); saved text styles remain
authoritative. Thumbnails reuse the already loaded Cormorant face without adding
font downloads to the homepage. No publication snapshots or customer typography
settings are rewritten.

The header's **VI / EN** control selects the application language. Vietnamese is the default; the application preference is saved in `cardora:application-locale` and the `cardora_locale` cookie, without changing routes, slugs, authentication callbacks, or payment return URLs. The shared `ApplicationLocaleProvider` also synchronizes same-origin editor iframes without navigation or recreating the editor.

Demo, standalone preview, and public invitations have a separate fixed **VI / EN** control. Their viewing language defaults to Vietnamese and remains independent of the application preference for the current mounted visit. Switching is presentation-only: it never writes locale into invitation content, image transforms, drafts, or publication snapshots. Names, addresses, custom text, and text overrides are preserved rather than automatically translated. Date formatting uses the selected viewing language while retaining the existing wedding timezone rules.

Central source-to-English dictionaries live in `src/lib/i18n/`; client controls use the locale hooks and server-rendered application pages use the small `<T>` client leaf. Missing entries fall back to the original text, not an automatic translation service. Add explicit entries and render them at the interface boundary when adding new static interface text; do not translate arbitrary user content or change stored validation values.

Site sharing metadata uses bilingual Vietnamese/English copy and the versioned Cardora social image. Set `APP_BASE_URL` and `NEXT_PUBLIC_SITE_URL` to `https://cardora.vn` in Production; the official domain is the production fallback. Published invitation previews use only active public snapshots and authorized public assets; a template cover is used when a custom cover is unavailable. Their image URL changes with the published snapshot, and image requests recheck public access rather than caching beyond expiration.

Run `node scripts/diagnose-social-preview.mjs https://cardora.vn/w/<slug>` to inspect browser and social-crawler HTML, redirects, metadata, cache headers, and the resulting image. After deployment, check representative active publications and request a Facebook or Zalo rescrape if their external caches retain an older preview. Image responses intentionally remain private and uncached so access and expiry can be rechecked.

### Studio Partner foundation (Task 1)

Apply **`20261226100000_partner_foundation.sql`** manually after the existing migrations. It depends on Supabase Auth and `20261214150000_admin_authorization.sql`; it does not change invitation ownership, customer RLS, prices, payment verification, entitlements, or publication fulfillment. No remote migration or deployment runs automatically.

`/partner/register` uses the existing authenticated Cardora account to collect business details and acceptance of the displayed `foundation-v1` registration terms. The `register_partner` database function derives the owner from `auth.uid()` and atomically inserts a pending organization and its owner membership. A per-applicant transaction lock and unique `created_by` constraint make concurrent submissions and ambiguous retries return the original application without changing its details. Task 1 permits **one founding application per user**, including rejected or suspended applications; resubmission, ownership transfer and reactivation are intentionally not implemented. The same user may hold memberships in multiple organizations while retaining their personal account and invitations.

`partners` stores a generated unique referral code, optional website/logo URLs, contact details, consent, status and decision metadata. `partner_members` supports `owner`, `manager`, `designer` and `sales`, with unique membership and a deferred founding-owner invariant. No logo uploads or member-management interface are included yet. Both tables have RLS: authenticated members can read their organizations and only their own membership; existing Cardora administrators can read applications. Clients have no direct insert/update/delete privileges, and service-role credentials are not needed for these partner routes. Registration and review are narrowly scoped security-definer functions with empty search paths and explicit execution grants.

`/admin/doi-tac` and `/api/admin/partners` reuse `authorizeAdmin` and `is_cardora_admin`. The database checks the administrator again for every review, locks the organization, and permits only pending → active/rejected and active → suspended. Repeated identical decisions preserve the first administrator and timestamp. Rejection/suspension require a reason. `/partner` directs users without membership to registration, shows non-active application/restriction states, and gives active organizations a minimal navigation shell. The account/header/sidebar and editor menus link to **Đối tác Studio / Studio Partner**. All new UI copy has explicit Vietnamese/English translations.

Future server operations should call `authorizeActivePartner(client, partnerId, allowedRoles)` and recheck `has_active_partner_membership(partnerId)` and the required role inside the write transaction. Reading application status is not an active privilege. Partner membership alone never authorizes access to customer invitations, payments, publications, entitlements, or personal information. Commissions, payouts, referral tracking, customer management and invitation delegation are not implemented.

Validation:

```bash
npm run typecheck
node --experimental-strip-types --test tests/partner-foundation.test.mjs tests/partner-api.test.mjs
TMPDIR=/tmp node --experimental-strip-types --test tests/partner-foundation-postgres.test.mjs
npm run build
```

The PostgreSQL test starts and removes its own local cluster (`pg_config`, `initdb`, `pg_ctl` and `psql` required), applies the full migration chain with Supabase-compatible auth/storage stubs, and verifies real constraints/RLS without connecting to a remote database. The browser fixture tests real application pages and handlers with **mock** Supabase responses; it is not a substitute for those database tests. Run it in a disposable checkout **without real `.env*` files**, never against your production app. In one terminal run `CARDORA_PARTNER_UI_TEST=true node tests/fixtures/partner-mock-service.mjs`. In another:

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3197 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=mock npm run build
CARDORA_PARTNER_UI_TEST=true NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3197 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=mock \
  npx playwright test tests/partner-foundation-ui.spec.ts
```

Before enabling public onboarding, review the foundation registration terms and support process with the product/legal owner; these terms do not promise commission rates or payout rights. Administrator audit references intentionally prevent deletion of an approving/rejecting/suspending Auth identity while it is referenced. Review account-retention requirements before changing that invariant.

Manual verification after applying the migration locally: sign in as an ordinary customer, open **Đối tác Studio**, submit the form, reload/retry and confirm a single pending application/owner membership. Use a second ordinary account to verify isolation. Sign in with an existing `cardora_admins` identity to approve or reject under `/admin/doi-tac`, then verify the owner's workspace status. Suspend an approved Studio and verify partner navigation disappears while personal invitations and payment history remain accessible. Repeat at a narrow mobile width and with the header language set to English.

### Studio Partner dashboard (Task 2, superseded by Task 2.1 below)

Apply **`20261227100000_partner_settings.sql`** manually after the Task 1 migration. It adds only `update_partner_settings`; no customer tables, policies or direct table-write grants change. The function checks `auth.uid()`, locks the organization against concurrent admin review, locks the caller's membership, requires active owner/manager membership, and updates only studio/contact name, email, phone and website. Approval, referral identity and roles cannot be passed to this function.

`/partner` and `/partner/settings` select an active organization through `?partner=<uuid>`. The ID is a selector, not authorization: each server render reuses `authorizeActivePartner`, and `/api/partner/settings` checks owner/manager access before calling the independently guarded database function. Unknown or unrelated selections fail closed instead of selecting another Studio. Non-active organizations retain only Task 1 status/restriction screens. Settings are read-only for designers/sales staff. Language preferences use the existing shared locale provider.

The desktop sidebar becomes a native modal navigation drawer on mobile, with keyboard focus management and Escape dismissal. Future navigation is visibly disabled and labeled coming soon. All four business metrics are unavailable—not zero—because partner invitation/customer/sales/commission data has not been implemented. Recent activity uses only saved organization timestamps, not invented business events or a complete audit log. Referral codes can be copied but have no tracking links. Logo uploads, payout accounts, member management and all Task 3+ business features remain out of scope.

Additional validation: `node --experimental-strip-types --test tests/partner-dashboard.test.mjs`; the existing partner PostgreSQL suite now covers settings permissions and unchanged customer policies. In the isolated mock browser setup above, run both `tests/partner-foundation-ui.spec.ts` and `tests/partner-dashboard-ui.spec.ts`.

Manual checks after local migration: approve two Studios and grant a test user membership in both; switch Studio on overview and settings and verify only the selected Studio changes. Exercise owner/manager updates and designer/sales denial, suspend the selected Studio, and retry an interrupted save. Check referral copying, sidebar/drawer keyboard navigation, English labels, and return links to the personal account and main website at desktop and mobile widths. Verify again against real Supabase before rollout; browser fixtures use mock responses and do not replace local PostgreSQL RLS tests. No remote migration or deployment is automatic.

### Single-account sales partner MVP (Task 2.1)

Apply **`20261228100000_partner_owner_mvp.sql`** manually after the Task 2 migration. It replaces only the settings function to require the active **founding owner**, using both `partner_members.role = 'owner'` and `partners.created_by = auth.uid()`. It retains transaction locks, validation and the permitted business-field allowlist. No organizations, memberships, role definitions, RLS policies or customer/payment tables are removed or changed.

The MVP dashboard and settings use `authorizePartnerOwner`, not manager/designer/sales workflows. The normal URLs are `/partner` and `/partner/settings`, without an organization switcher. Existing `?partner=` URLs work only for the caller's founding partner; another ID is denied, even for a legacy manager membership. One founding application is enforced by the existing unique `created_by` constraint. Extra non-owner memberships remain stored but are not passed into the dashboard; no-owner or ambiguous-owner records fail closed with a support message, rather than arbitrarily selecting a partner. Pending, rejected or suspended founding owners retain only their own application status screen and cannot fall back to another active membership.

Navigation contains Overview, Invitations, Customers, Commissions, Withdrawals and Settings. Future features remain disabled. Overview contains the actual referral code, an inactive coming-soon referral link, five unavailable metrics (invitations, customers, eligible sales, commissions and available withdrawal balance), and a coming-soon recent commission transactions section. Saved application/approval milestones remain separate from commission transactions. No financial calculations, tracking links or fabricated balances are provided.

Future implementation must reuse personal Auth ownership, the existing editor, PayOS payment, publication and entitlement flows. Partner business invitations need an **explicit, server-authorized relationship** to the founding partner; never treat all invitations belonging to its user as business invitations. Do not introduce employee delegation or ownership transfer. Both future sales channels—referred customers and invitations created by the partner for customers—will use the existing Cardora payment system; attribution, commission recording and withdrawals are not implemented.

### Partner customers and invitations (Task 3)

Add `20261229100000_partner_customers_invitations.sql` after the existing partner owner MVP migration through the normal reviewed migration process. No existing invitations are backfilled, reassigned, or converted. This task does not apply migrations remotely or deploy.

`partner_customers` contains minimal wedding/customer contact information and an archive flag; customers do not need Auth accounts. `partner_invitations` explicitly associates an existing owner-owned invitation with one partner and customer. Its composite customer foreign key prevents cross-partner links, its identity trigger prevents reassignment and mismatched invitation ownership, and each customer may have many invitations. Existing multiple publications remain associated with the same invitation.

`/partner/customers` provides creation, editing, name/phone search, archiving/restoring, template selection, and associated invitation links. `/partner/invitations` embeds the existing My Invitations cards with customer and status filtering. New templates prefill the customer's bride/groom names and optional wedding date using the existing draft factory and content schema. Editing, image uploads, preview, PayOS checkout, publication, expiry progress and sharing continue through the existing cloud editor and publication components. Personal My Invitations excludes explicitly linked business invitations. Overview counts are exact partner-scoped counts; archived customers are excluded. Financial metrics and withdrawals remain unavailable.

All customer/link tables have RLS and no authenticated direct mutation grants. Active founding owners may read their records; narrowly scoped security-definer RPCs authorize again inside the transaction. Creation uses caller-generated UUIDs, preserves the original customer on replay, and atomically inserts both invitation and relationship under an advisory lock. Retrying the same invitation ID cannot create another invitation. Customer/list responses validate their organization scope, and database reads are batched rather than silently truncated by Supabase's default row limit.

Additive restrictive policies intersect existing invitation ownership, publication/payment/preparation reads and private asset policies. Suspended or otherwise inactive owners cannot operate business invitations via direct cloud editor requests or browser draft/storage writes. Service-role checkout entry points verify authenticated invitation access; new payment/preparation/pending-publication inserts also lock and verify the partner. Narrow wrappers serialize owner-initiated republication and publication snapshot updates with suspension, preserving the existing implementations behind non-callable internal functions. User status/cancellation endpoints check session-scoped order visibility before contacting the provider. Verified webhook reconciliation and already-paid fulfillment remain unchanged, as do pricing and publication-scoped entitlements. Public published invitations retain their existing public visibility/expiration rules; suspension is not retroactive revocation of a customer's paid publication.

Task 3 tests are `tests/partner-customers.test.mjs`, `tests/partner-customers-ui.spec.ts`, and additions to the existing partner PostgreSQL and payment API/checkout regressions. Browser fixtures are opt-in (`CARDORA_PARTNER_UI_TEST=true`), loopback-only, and use a disposable application checkout with fake public credentials; never point them at production Supabase. Run `npm run typecheck`, `npm run build`, the selected payment/publication/application tests, and the disposable PostgreSQL migration-chain suites. Run partner browser specs with the isolated Playwright config and one worker because they share a local fixture.

Manual verification on a reviewed local/staging database:

1. Register and approve a partner with the existing admin flow. Create, edit, search, archive and restore a customer at desktop and mobile widths in both languages.
2. Create two invitations for the customer with different templates; verify names/date, cloud saves, images and preview. Check customer filtering, exact overview counts and separation from an existing personal invitation.
3. Use the unchanged checkout in the cloud editor; verify QR download, account copying, bank details, payment recovery, publication-scoped entitlements, multiple publications, expiry and public link sharing using the approved PayOS test procedure.
4. Interrupt creation after the request, retry with the retained UUID, and confirm only one customer/invitation exists. Test a second unrelated partner account and attempted forged customer IDs.
5. Suspend the partner and retry direct editor, draft/storage writes, payment preparation/create/status/cancel and publication actions. Confirm personal invitations remain usable and an already-paid order still fulfills through the verified webhook/recovery path.

Remaining limitations: browser coverage uses Chromium at desktop/mobile widths with mocked local Auth/database/publication responses, not a live PayOS transaction or real-device Safari/Zalo. Trusted Storage integration needs the existing opt-in disposable Supabase environment; database policies and existing asset regressions are tested separately. The minimal customer UI loads the partner's records in batches and filters locally; a larger customer base should introduce server-side pagination/search in a later task. No customer Auth linking, employee delegation, referral attribution, commission recording or withdrawals are implemented.

Run the partner application/database suites and both desktop/mobile browser specs documented above. Manually verify a founding owner with extra active legacy memberships sees only their own partner and cannot edit another partner, all three non-owner roles are denied, and suspension cannot be bypassed by those memberships. Verify personal invitations remain independent, Vietnamese/English navigation has six items, referral/financial placeholders are unavailable, and owner settings can be safely retried. Existing legacy non-owner access is intentionally retired from MVP operations; stored memberships are not deleted. Real Supabase and physical-device checks remain required before rollout. No remote migration or deployment is automatic.

### Partner referrals and commissions (Task 4)

Add `20261230100000_partner_referrals_commissions.sql` after the Task 3 migration through the normal reviewed migration process. No remote migrations or deployment are performed by this implementation. This section supersedes the earlier referral/financial placeholders; withdrawals are implemented in Task 5 below.

Overview generates `/?ref=PARTNER_CODE` from the configured `APP_BASE_URL`, with copy/share actions. Use the canonical public HTTPS origin in production. The proxy validates codes against active partners using a trusted service client and issues an opaque, HttpOnly, SameSite=Lax cookie expiring 30 days after the first eligible visit. Subsequent links do not extend or overwrite that window. Verified Auth sessions bind that token to the account, retaining first touch across browsing, sign-in and OAuth return journeys; the database allows replacement only after expiry. Browser parameters never directly select a commission recipient. Founding partner owners cannot earn referral commissions on personal invitations, including through another partner's link.

An insert trigger snapshots one partner, attribution source, actual VND payment amount, plan and effective integer rate on each new payment order. Explicit `partner_invitations` business relationships take precedence over referrals. No old orders are backfilled or reassigned. Default commission is 3000 basis points (30%); existing Cardora administrators can set per-partner overrides, reset to the default, or configure the default through the protected commission endpoint. Rate updates are audited and serialized with snapshot creation. Calculation is `floor(eligible_amount_vnd * rate_bps / 10000)` using PostgreSQL bigint arithmetic, rounded down to whole VND. Paid upgrades snapshot only the existing checkout's actual incremental charge.

The append-only ledger earns one credit per payment only after an explicitly commissionable genuine PayOS checkout marker, verified payment event and completed trusted fulfillment. Production retains automatic eligibility for the configured PayOS client. Development/staging is non-commissionable by default; an authorized operator may set the **server-only** `ENABLE_LIVE_PARTNER_COMMISSIONS=true` for genuine merchant transactions. Only the exact lowercase value enables opt-in. Do not prefix it with `NEXT_PUBLIC_`, accept it from request data, or enable it in fixture/mock environments. Eligibility requires a client created by the configured server PayOS factory; substituted/mock clients cannot opt in. The development publication/test-payment flow does not create this marker. No credit is created for unpaid, cancelled, expired, unverified, non-opted-in development/mock transactions or free republication. Existing webhook verification, pricing, entitlement validation and publication snapshots are unchanged. The unique credit index and payment lock make duplicate webhooks, polling and concurrent retries idempotent. An active-at-checkout snapshot is honored if the partner is later suspended; new attribution is blocked during suspension.

Restart the application after changing the flag. It applies to future authorized pending checkouts, not retroactively to paid orders; never toggle an existing paid order back to pending. Opt-in authorizes financial recognition, not a simulated provider response or a substitute for provider verification. The production factory uses the installed PayOS SDK's authenticated provider endpoint and has no mock-response configuration. Test fixtures and network/provider substitutions must stay in isolated databases; arbitrary interception of trusted server networking is not a supported live provider.

Commission failures cannot roll back legitimate customer fulfillment. Immutable attribution and verified completed payment remain durable recovery candidates. The existing protected payment-recovery cron also reconciles missing credits, reports failed counts as retryable errors, logs order IDs/SQLSTATE, and persists failed attempt metadata. Failed candidates rotate behind untouched candidates to avoid starvation; operators must monitor cron failures and unresolved attempts. The current daily scheduler is unchanged.

#### Reviewed historical exception: order e752bf3f-c720-4222-9713-e054966c25e0

The confirmed missing marker excluded this real localhost PayOS payment from both recording and recovery. Its immutable direct-sale snapshot is 249,000 VND at 2000 bps: **49,800 VND**, regardless of later rate changes. An authenticated read of the existing PayOS request matched provider order `42642753281783`, the stored link, `PAID`, 249,000 VND paid, zero remaining, and transaction reference `6cc49ad0-a03d-48ce-bbbf-d3d7314469c7`. This read did not create a payment, perform a refund, or prove the absence of an external refund. Obtain fresh provider evidence and merchant confirmation immediately before any financial adjustment.

1. Run [`partner_commission_order_diagnostic.sql`](supabase/verification/partner_commission_order_diagnostic.sql) using an authorized database-owner SQL Editor session. Confirm the exact order/partner/link, original 20% snapshot, completed fulfillment, verified event, no credit/reversal, and no unresolved late/reconciliation events. Review the hosted function definitions for schema parity.
2. Independently re-read the **existing** payment through the configured PayOS SDK or merchant portal. Match the order code, link id, transaction reference, full amount and successful status. Confirm with the merchant that it was not simulated, refunded, or reversed and that this historical order is approved for commission. Retain that evidence in restricted operator records and compute its SHA-256 fingerprint. Do not paste bank details or credentials into SQL.
3. Review [`reconcile_partner_commission_e752bf3f.sql`](supabase/verification/reconcile_partner_commission_e752bf3f.sql). Fill its review fields: `reviewed=true`, an existing administrator UUID, evidence hash, fresh verification timestamp, provider link/reference, paid/remaining amounts and status, and both financial approvals. By default it refuses unreviewed execution and ends with **ROLLBACK**. It is not a public API, reusable bypass RPC, migration, or permission change.
4. Run the rollback preview only after approval to test the exact transaction. For separately approved persistent execution, change only the final `ROLLBACK` to `COMMIT` and run in the authorized database-owner session. The procedure locks the order then partner finances, checks fixed identities and immutable terms, creates only the missing checkout marker, and calls the existing `record_partner_commission`. It asserts the unique 49,800 VND credit and original `earned_at`, then records an idempotent `partner.commission.historical_review` payment event containing reviewer UUID and receipt fingerprint. Any failure rolls back marker, credit, holding snapshot and audit together. Repeating the same approved procedure cannot duplicate the credit or audit.
5. Re-run read-only diagnostics and reload Overview, Commissions, Withdrawals and Admin financial views. Expect 249,000 VND eligible sales, one earned direct-sale entry, and 49,800 VND total commission. During the original holding window expect 49,800 VND held and zero available, assuming no other funds. Maturity remains **original fulfillment time + snapshotted holding duration**, not reconciliation time; a late correction may already be available. Recovery invalidates shared financial page caches when credits are recorded; direct SQL does not push updates to an open browser, so reload after administrator execution.

No migration is required: the reviewed exception reuses existing marker, ledger, holding and payment-event structures. Neither SQL script executes automatically. Do not run either a recovery mutation or this exception against hosted financial records without explicit approval. Missing attribution, mismatched rate/amount, refunds or unverified provider evidence require separate investigation, not invented snapshots or manual ledger inserts.

Partner and admin commission views use ledger-derived net sales, net earned commissions, net attributed order counts and history. Partners see no referred customer identity, private invitation content, guests, assets or bank credentials. Active founding-owner RLS scopes ledger reads; only trusted earning functions and administrator-only audited rate/reversal functions can mutate financial data. Date/source/status filters are local to the authorized history. There is no editable wallet balance.

Confirmed full refunds can be accounted for with an administrator-only compensating negative entry via `POST /api/admin/partners/commissions` with `{creditId, reason}`. Original credits are never deleted or rewritten; repeating the reversal returns the same entry. This does not execute a refund or detect one automatically. PayOS automatic refund detection, partial refunds, re-credit after reversal and payouts require later design and operational verification.

Task 4 tests include `partner-referral.test.mjs`, `partner-commissions-ui.spec.ts`, `partner-referral-ui.spec.ts`, additions to the complete-migration partner PostgreSQL suite and recovery-route regressions. Browser tests are opt-in, use fake loopback-only services and a disposable checkout, and run with one worker. They exercise Google/Facebook PKCE redirects and the application callback with a controlled token exchange, not real provider authentication. Live PayOS and physical Safari/Android/Zalo verification remain required before rollout. Commission history is currently unpaginated; larger ledgers require server-side pagination and indexed filters.

Manual verification on a reviewed local/staging environment:

1. Approve a partner, copy/share its referral URL, visit anonymously, browse templates and authenticate with email and both configured OAuth providers. Verify first touch, 30-day expiry, invalid/suspended codes and a second referral link.
2. Complete one referred personal checkout and one explicit partner business checkout through the approved real PayOS procedure. Confirm exactly one ledger credit after fulfillment, no personal-owner self-referral, and no duplicate credits on repeated webhook/polling.
3. Change an admin rate before and after order creation, complete a second paid publication and a paid upgrade, and verify snapshots and incremental-amount rounding. Suspend after checkout and verify the paid customer still fulfills and earns the original snapshot.
4. Review bilingual desktop/mobile totals, filters and admin rate reset. Attempt cross-partner reads and partner financial writes; verify referred private content remains inaccessible.
5. Simulate a ledger outage locally, verify fulfillment completes, restore recording and run authenticated recovery. Confirm one recovered credit and observable failed-attempt metadata. Record a confirmed full reversal twice and verify a single compensating entry and reduced net totals.

### Referred customer visibility and read-only diagnosis

Apply `20270102100000_partner_referred_customer_visibility.sql` after the existing
Partner migrations through the reviewed migration process. It adds a read-only,
owner/Admin-authorized projection; it does not rewrite referral bindings,
payments, rates, commissions, or withdrawal records.

Partner Customers separates direct customers from referred customers. Direct
customer invitation management is unchanged. Referred customers are identified
only by a partner-scoped anonymous identifier, referral dates, eligible sales,
earned commissions, and credited order counts. No account UUID, email, name,
referral bearer token, invitation identifier, image, or guest data is returned.
Totals exclude fully reversed credits and come from the immutable ledger.
Customers reload on window focus, and payment financial invalidation includes
the Customers page.

`supabase/verification/partner_commission_order_diagnostic.sql` runs in a read-only
transaction. Set its target to the actual failed order UUID before running it
with an independently supplied authorized database-owner connection. It includes
current referral binding/visit evidence, partner identity, immutable order/rate
snapshot, live marker, verified event, fulfillment, credit/reversal status, and
recovery attempts. A current binding or current rate cannot reconstruct missing
historical attribution. Do not run recovery or credit operations without verified
historical evidence and explicit administrator approval.

`tests/partner-referral-local.test.mjs` is opt-in actual-application Chromium
coverage against a task-owned Supabase stack at `127.0.0.1:55321` /
`127.0.0.1:55322` with the complete migration chain. Supply
`CARDORA_REFERRAL_LOCAL_CONFIG` as the private JSON output from
`supabase status -o json`, and `CARDORA_REFERRAL_LOCAL_WORKDIR` as an isolated
application checkout without `.env*` files. It starts/stops its own application
and signed PayOS HTTP fixture; no provider payment is executed. Run it with
`node --test tests/partner-referral-local.test.mjs`. Set
`CARDORA_REFERRAL_LOCAL_PRODUCTION=true` to use a production build in that
checkout, built against the same local public Supabase URL/key. It covers new
registration, existing Client login, navigation/reloads, Premium payment,
duplicate signed webhooks, publication, exact 74,700 VND commission, anonymous
customer visibility, and private invitation isolation at desktop/mobile widths.
Real Google/Facebook provider authentication is not exercised by this test.

### Partner withdrawals and manual payouts (Task 5)

Add `20261231100000_partner_withdrawals.sql` after Task 4 through the normal reviewed migration process. It is additive: no commission or payment records are rewritten or removed. This implementation does not apply remote migrations, deploy, or transfer money.

An active founding partner owner can save one receiving bank account in protected settings. Bank names, holder names and 6-34 character ASCII alphanumeric account strings are validated on both server and database; leading zeros are preserved. Numeric bank BIN identifiers are not offered as verified bank selection: use the bank's name. No bank/account ownership verification is performed. Bank details are stored separately from `partners` and are not exposed by ordinary organization or referral queries. Summary views mask account numbers. Every withdrawal freezes the bank account, amount, minimum, fee and net payout from its creation; later bank/configuration updates do not change that request.

The reviewed forward migration `20270104100000_partner_immediate_withdrawals.sql` changes the policy to any positive whole-VND amount up to the available balance, with zero fees and no holding period or scheduled payout day. It records an immutable release for each currently held, unreversed credit, retains original hold and ledger snapshots, and records the previous settings separately. Newly earned credits have an immediate zero-day hold snapshot. Administrator-reviewed payouts remain manual; Cardora's 48-hour message concerns a response to the request, not completion of a bank transfer. Apply the migration before deploying the matching application, which rejects outdated policy projections.

All balances derive from the append-only ledger and withdrawal states:

| Value | Formula |
| --- | --- |
| Gross earned commissions | Sum of credit amounts |
| Reversed commissions | Absolute sum of compensating reversal amounts |
| Net earned commissions | Gross earned minus reversed |
| Holding commissions | Unreversed, unreleased credits whose maturity timestamp is still in the future |
| Reserved amount | Requested gross amounts for pending and processing requests |
| Paid withdrawals | Requested gross amounts for paid requests, including any snapshotted fee |
| Available withdrawal balance | Net earned minus holding minus reserved minus paid |
| Net external payout | Requested gross amount minus snapshotted fee |

Available balance is signed. A reversal after payout can create a negative position; it remains visible and blocks new withdrawals. Reversing a held credit removes it from both net earned and holding, without incorrectly taking already-mature funds twice. There is no separately editable wallet, manual balance adjustment or automatic debt settlement.

Withdrawal creation checks active founding ownership, bank information, a positive whole amount and authoritative available funds inside one transaction. A per-partner transaction advisory lock is shared by ledger insertions (credits and reversals), bank updates, withdrawal creation/cancellation and admin lifecycle operations. A partial unique index permits only one pending/processing request per partner. A partner-scoped UUID idempotency key returns the original request on retry; reusing it with a different amount fails. Balances change only through the authoritative state, so cancellation/rejection cannot release funds twice.

| Transition | Actor and conditions |
| --- | --- |
| New -> Pending | Active founding owner; sufficient matured funds and saved bank account |
| Pending -> Cancelled | Active founding owner; cancellation reason required |
| Pending -> Processing | Cardora administrator; active partner and sufficient current backing |
| Pending -> Rejected | Cardora administrator; recorded reason |
| Processing -> Paid | Administrator confirms the external transfer and supplies a unique normalized bank reference |
| Processing -> Rejected | Administrator records a reason and explicitly confirms no external transfer occurred |

Processing is not payment confirmation. No external bank transfer is initiated by Cardora. Requests and status history remain stored; completed payouts and bank/amount snapshots are immutable through normal operations. Case-normalized transfer references have database uniqueness, and repeating paid confirmation with the same reference is idempotent.

A reversal during processing permanently flags the request and appends a reconciliation history event. Suspension or insufficient backing also flags the request in financial reads and blocks normal processing/confirmation. Reservations are not automatically released when an external transfer might already have begun. As approved for this workflow, an administrator may confirm an already-made external transfer despite a reversal/suspension only with an explicit reconciliation acknowledgement, reason and transfer reference. This consumes the original gross reservation and preserves any deficit. Processing rejection always needs explicit no-transfer confirmation. Suspended owners cannot create/cancel/update bank data through partner endpoints; administrators must resolve their outstanding requests safely.

Protected pages are `/partner/withdrawals` and `/admin/rut-tien`. Overview, commissions and withdrawals use the same financial projection. Mutations invalidate the relevant partner/admin paths and clients refresh their data. Bank, withdrawal, hold and audit tables deny direct browser mutations; narrow authenticated security-definer operations repeat authorization and enforce state transitions. Partners cannot approve payouts or edit ledger entries.

Task 5 tests add `tests/partner-withdrawals.test.mjs`, `tests/partner-withdrawals-ui.spec.ts` and `tests/fixtures/partner-withdrawal-postgres.mjs`, executed by the complete-migration partner PostgreSQL suite. The local browser fixture has no live bank or Supabase integration. Run typecheck, production build, focused lint, selected application/payment/publication regressions, the disposable migration-chain PostgreSQL suites and production partner browser specs with one worker.

Manual verification on a reviewed local/staging environment:

1. Save and update a bank account with leading zeros and an alphanumeric account. Verify masked summaries, unverified wording, unauthorized access rejection and preservation of old withdrawal snapshots.
2. Before the policy migration, record held-credit, reservation and paid-history totals. Afterward verify unreversed holds are released, new credits are immediately available, and original snapshots and history remain unchanged.
3. Submit concurrent requests and replay a retained idempotency key after an uncertain response. Confirm one reservation, zero fee, positive whole-VND and insufficient-funds validation, and safe pending cancellation.
4. Start processing as an administrator. Confirm no payment is recorded until the manual external transfer is independently checked. Enter a bank reference once; retry it and attempt duplicate-reference/invalid-transition mutations.
5. Reverse a mature credit before processing and after a completed payout. Verify blocked unbacked processing and visible negative balance. Reverse or suspend during processing; verify the reconciliation warning, explicit paid acknowledgement and no-transfer-confirmed rejection.
6. Compare bilingual desktop/mobile overview, commissions, withdrawal history and admin accounting. Verify cross-partner isolation and unchanged personal invitations, PayOS checkout, publication entitlements and commission recovery.

Remaining risks: administrators must independently verify bank details and external transfers; Cardora cannot detect forged references, actual bank ownership, automatic refunds or bank settlement. Reusing semantically equivalent references with different text cannot be fully prevented without bank integration. Large histories are currently unpaginated. Real-device Safari/Android/Zalo, live Supabase RLS and manual bank operations require staging verification. There are no automated transfers, partial refunds, taxes, multi-currency wallets, employee roles or payout retries that initiate money movement.

### Partner direct and referral inventory

`20270102100000_partner_referred_customer_visibility.sql` supplies anonymous referred customers.
The additive `20270103100000_partner_inventory_summary.sql` supplies authorized overview counts and
read-only referral publication summaries. Run `supabase/verification/partner_inventory_schema_diagnostic.sql`
in the configured Supabase SQL Editor to inspect migration history and function definitions without writes.
Review and apply missing migrations through the normal administrator-controlled migration process before
using the updated application; missing projections produce an explicit error, not misleading zero counts.

Overview includes active direct customers and distinct anonymous referred customers. Direct CRM IDs and
referred account identifiers have no verified linkage, so they are not merged through names or contact data.
A direct, explicitly saved draft without publications counts once; after publication, its publications
replace that draft unit. Multiple publications from one source count separately. Referred invitations count distinct
publications with non-reversed referral commission credits, not payment orders; upgrades share their existing
publication unit. Referred customers can appear before their first eligible purchase. Archived direct CRM
records remain manageable in the customer list but are excluded from overview totals.

Customers and invitations have All, Direct and Referred source controls. Referred summaries expose only
partner-scoped anonymous IDs, referral dates, purchased plan/status/date, eligible sales, order counts and
earned commissions. They do not grant invitation management, private content, contact data, photos, guests,
RSVPs or links. Clients retain ownership. Existing direct management is unchanged.

Apply the reviewed `20270105100000_explicit_invitation_drafts.sql` migration before deploying the matching
application. It preserves historical drafts where save intent is unknown; new checkout and Partner editor
recovery drafts stay hidden until explicitly saved. Published cards link back to their source editor, and
pending checkout can be resumed from payment history. The migration does not remove source records.

Verified fulfillment invalidates overview, customers, invitations, commissions, withdrawals and Admin
financial paths. Open overview/customer/invitation pages reload on focus, visible-tab return or the existing
publication-update event; server invalidation alone is not a cross-browser push notification. No attribution,
commission-rate, seven-day holding, withdrawal or payment rules are changed.

Manual verification after reviewed migration application: reload Partner overview and compare the direct/
referral breakdowns against all three source views. Verify one referred account making multiple purchases
counts once, an upgrade does not add an invitation, and multiple publications do. Compare eligible sales and
commissions with the financial view, switch away and back after a separate Client purchase, and confirm
referral cards have no editing actions or private links on desktop/mobile in Vietnamese/English. Repeat as
another Partner to verify isolation. Local coverage is in `tests/partner-inventory-ui.spec.ts`,
`tests/fixtures/partner-inventory-postgres.mjs` and `tests/partner-referral-local.test.mjs`.

### Adjusting invitation images

Click or tap an image to select it, then choose **Căn chỉnh ảnh** beside **Đổi ảnh**, or double-click/double-tap the image. A two-finger pinch directly on an editable iframe image starts the same adjustment session in place, with compact nonmodal controls. The shared session supports dragging, midpoint-anchored two-finger pinch zoom, a 100–300% slider, and mouse-wheel zoom while adjusting. **Vừa khung** shows the entire image with intentional empty areas; **Đặt lại** returns to centered cover mode. **Hủy** restores the previous rendering; **Hoàn tất** writes the source-bound transform to the existing local draft. Use **Lưu bản nháp** to synchronize an account draft, then publish or re-publish to update the public invitation.

The mobile editor uses one flex-sized `.editor-panel-content` scroll body across every tool. The shared `usePanelViewport` hook handles Visual Viewport resize/panning, focus changes and orientation changes, with an `innerHeight` fallback. Editable focus plus significant viewport shrink activates keyboard mode: the open sheet fills the area below the header, bottom navigation is hidden, and the sheet covers the preview without unmounting its iframe or audio. The preview must remain CSS-visible so the shared audio ownership guard does not suspend it. The viewport height is applied once, with its top offset; there is no additional keyboard-height padding. Dismissal restores the existing sheet size and navigation without changing tabs or data. Focus revelation scrolls only the form, and mobile editable controls use at least 16px text without disabling pinch zoom. The Reunion workspace uses the same panel and hook. Normal mobile safe-area layout and desktop layout remain unchanged. Form updates do not recreate the scroll container. Wedding events expose **Cập nhật bản đồ**, **Xem bản đồ & chỉ đường**, then **Lưu buổi lễ**. The combined action opens the existing inline map preview with venue/address and an explicit Google Maps directions link; missing embeds show a status message while keeping directions available.

Keyboard regressions are in `tests/editor-keyboard.spec.ts` and `tests/editor-sheet-scroll.spec.ts`; run them through Playwright with Chromium and `--browser=webkit`. These use simulated Visual Viewport changes, not a physical iPhone keyboard. Device checks still need iPhone Safari/Chrome and Android Chrome, native keyboard animation/dismissal, Vietnamese/English IMEs and orientation changes.

`node --experimental-strip-types --test tests/reunion-keyboard-e2e.mjs` exercises the actual local-only Reunion editor in both engines using an isolated, loopback-only application copy, without environment files or database credentials/writes.

### The Reunion local lifecycle

For manual UI testing, run `node scripts/dev-reunion-local.mjs` with the existing
isolated Supabase stack running. It starts a separate loopback-only application at
`http://127.0.0.1:3001` from a temporary copy, without changing `.env.local` or
loading production environment files. Local API credentials are read into memory
from that stack's Studio container; the service-role key is server-only. The
launcher sets the two visibility variables below, the local publishable key,
server-only service-role key and `APP_BASE_URL`. Live payment credentials are not
loaded. Use a local test account for explicit draft saving; existing production
accounts are not part of this database. Restart the launcher to pick up source
changes; stopping it removes the temporary copy.

The Reunion is registered in the shared gallery, Họp lớp category, search, detail,
demo, editor, public renderer and organizer-based partner creation flow, with Basic
selected by default (129,000 VND). `npm run dev` enables Reunion discovery in the
header, all-templates gallery and `/templates/reunion` without changing the
configured database. It remains hidden in normal production configuration:
production-build local verification still requires both
`NEXT_PUBLIC_CARDORA_REUNION=local` and
`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321`.

New Reunion invitations select the rights-confirmed admin-library track
“Bạn ơi về họp lớp” by Mộc Lan
(`library:efb4d6e4-6bf1-4478-94a8-0d1694685cb5`) with automatic playback.
Preview, demo, editor and published invitations reuse the shared music player,
including browser autoplay recovery and foreground resume after Google Maps.
The editor uses the existing music selector and authorized upload flow. Saved
music settings are preserved; legacy local drafts without music settings remain
silent. The track must stay active and rights-confirmed in the admin library;
unavailability is reported by the player, never replaced by an unofficial URL.

The Reunion editor reuses `EditorWorkspaceLayout` and `editor-workspace.css` from
the wedding editor: the header, tool rail, responsive settings sheet and centered
390px/1000px preview share the same geometry and independent scroll areas.
Information, photos, venue/schedule and music stay in separate tools without
unmounting editable fields. Preview uses the current local draft; saving,
Basic checkout, publication updates and existing music choices keep their
existing storage and API paths. No wedding-specific content fields are shown.

Each Reunion venue automatically renders the shared wedding `VenueMap`. Standard
Google Maps URLs and addresses use the existing destination parser; shortened
links use `/api/maps/resolve` with the same Google-only redirect validation.
Changing a location updates the editor iframe without reloading. Generated embed
URLs are bound to their original link/address so stale resolutions cannot replace
a newer venue; the optional map fields survive local/cloud save, publication and
republication, including older drafts with no map configuration. Directions and
copy-address buttons remain available, and the shared map interaction lock keeps
mobile invitation scrolling usable. Maps remain available on Basic.

The Reunion's yearbook design uses a courtyard cover, ivory paper, chalkboard
green and red flamboyant accents. The cover, letter, schedule, school-memory
postcard, footer and all gallery photos are independently editable through the
shared **Hình ảnh** tool. Clicking a preview photo selects its settings;
double-click/double-tap opens the shared crop editor, and two-finger touch opens
direct pinch/drag adjustment. Replacement, upload, zoom, repositioning and reset
reuse the wedding image components and validated local image repository.
Source-bound transforms live with each Reunion photo, travel through local/cloud
drafts and preview messages, and are rewritten with protected asset references
for publication and republication. The four section-photo slots are optional in
legacy drafts and resolve to their original defaults; these fixed template photos
do not change Basic's existing cover/gallery allowance. Polaroid frames, rotations,
captions and default aspect ratios are unchanged. Existing saved
photos and empty albums are preserved; the old `classroom.webp` remains valid for
legacy drafts. Photo attribution, licenses and differences from the requested
subjects are documented in `public/images/reunion/LICENSE.txt`, with an accessible
credit disclosure in the invitation. Viewport-triggered photo reveals run only
when reduced motion is not requested; photo upload, crop and positioning retain
the existing persistence behavior.

Apply `20270108100000_reunion_publication_updates.sql` after the existing partner
migrations. It replaces only the inner publication-update validator, preserving
the partner authorization wrapper, revision checks, publication-scoped paid
entitlements and verified asset identities. Reunion snapshots use reunion content
without bridal placeholders; wedding snapshots retain their wedding projection.
Republication preserves the publication URL, expiration and payment records.
Legacy publications continue through their existing update path.

`node scripts/test-reunion-local.mjs` runs the actual application against the
existing disposable Reunion stack, including signed local payment simulation,
protected images, republication, rejected updates and organizer partner
publication/commission checks. The launcher reads only that stack's credentials
into child-process memory and excludes production environment files. No real
PayOS charge or production write is performed. Separate release-readiness item:
the historical `20270104100000_partner_immediate_withdrawals.sql` must be applied
in one transaction because of its top-level `LOCK TABLE`; this new migration
does not modify or repair historical migration files.

Inline albums, carousels and the fullscreen gallery support temporary 1–4x touch zoom, midpoint pinch, double-tap 1x/2x, and bounded one-finger panning. Single-finger scrolling and native carousel swiping remain available at 1x. Touch taps wait briefly to distinguish double taps from opening the fullscreen gallery. Offscreen or switched images reset their viewing transforms; closing the viewer removes gesture listeners and pending animation frames. These transforms are composited outside the saved crop and never enter invitation JSON or trigger uploads/autosave. Touch handling is scoped to images, uses non-passive Touch Events to claim the second contact, and batches visual updates with animation frames; real iOS/Android and embedded-browser gesture arbitration still needs physical-device checks.

Per-image normalized transforms live in `theme_configuration.imageTransforms` and are included in the public snapshot allowlist. Source-bound transforms do not carry over to a replacement image. Upload optimization preserves the complete, uncropped image; subsequent adjustments never recompress or crop that stored asset. The browser renders the crop without changing template frames, masks, or layout. Old invitations without transforms retain their existing rendering. Controls exist only in the editor, not in read-only previews or public invitations.

Moonlit Garden, The Eternity, and The Vow have an independent **Lời cảm ơn – Ảnh nền** image. Until it is customized, the closing background inherits the existing opening image and its crop so older drafts and publications retain their appearance.

### Optional account configuration

1. Create a Supabase project and copy its Project URL and **publishable** key (the legacy anon key is also supported) from the project's Connect/API settings. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Never use a secret or service-role key here. Rebuild the app after changing these public values.
2. In Authentication → Providers → Email, enable email/password sign-in, email signup and **Confirm email**. Set a minimum password length of 8 or greater. Enable an appropriate SMTP provider before sending real email; the default service has restrictions.
3. In Authentication → URL Configuration, set the Site URL to the application's actual origin, e.g. `http://localhost:3000` locally or the HTTPS production origin. Add the same origin to the redirect allow list. Use separate projects or correct Site URLs for different environments.
4. In Authentication → Email Templates, replace the link in **Confirm signup** with `<a href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=email">Xác nhận email</a>` and the link in **Reset password** with `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=recovery">Đặt lại mật khẩu</a>`. Allow the application's `/auth/confirm` URL in Supabase's redirect allow list. Keep the rest of each template as appropriate. These token-hash links work when opened on a different device and are single-use; local drafts and uploads remain on their original device.

Without these variables, the public demo remains available, account actions show a configuration message, and protected pages redirect to sign-in. Registration, recovery and session behavior require a configured Supabase project to verify end to end.

### Invitation storage foundation (partial)

`supabase/migrations/20261209000000_invitations_foundation.sql` defines an owner-only invitations table and a private `invitation-assets` Storage bucket. Signed-in users can manually save editor content and theme settings to their account and reopen them from My Invitations. The save retains references to custom images and music, but those files remain on the original device and are not uploaded or backed up. Guest drafts remain local; they can be saved to an account from the editor after signing in. Deleting a record does not yet remove stored assets.

The legacy guest-management migrations retain historical guest data and tables. The new dashboard is read-only and uses public invitation RSVP submissions instead of manual guest records.

To prepare a Supabase project, review and apply the migration with the Supabase CLI or the dashboard SQL editor. It creates the bucket and policies; do not make the bucket public. Assets must be stored under `<owner UUID>/<invitation UUID>/<asset name>` and accessed using authenticated requests or short-lived signed URLs. The bucket accepts JPEG, PNG, WebP, MP3, WAV, OGG and MP4 audio up to 15 MiB. The editor accepts source images up to 50 MiB and optimizes them before storage; stored image output remains bounded by the existing 15 MiB bucket limit. Verify these limits/MIME types in deployed buckets, but do not allow HEIC uploads to Storage or raise hosting API request limits: HEIC is converted locally, and binary assets upload directly through authenticated Supabase Storage. Existing local drafts and IndexedDB assets are not migrated by applying this SQL.

### Phase 3B.2 invitation publishing

After the foundation and legacy guest migrations, apply `supabase/migrations/20261209040000_wedding_publishing_foundation.sql`, `20261209050000_public_wedding_publication.sql`, `20261209060000_harden_wedding_publishing.sql`, `20261209070000_public_rsvp.sql`, then `20261209080000_publishing_rsvp_postgres_compat.sql`. The RSVP migration creates response and private rate-limit tables, grants owner-only reads, and revokes manual guest writes. The compatibility migration replaces publishing validation with PostgreSQL-supported safe JSON key counting, qualifies the rate-limit table under its empty search path, and enforces published RSVP settings atomically with submission. It preserves the publishing authorization, entitlement and exact asset checks. Do not recreate the invitations table or make the `invitation-assets` bucket public. Published assets continue to receive short-lived signed URLs. Anonymous users cannot query RSVP rows; the server submission route uses the server-only service-role key.

To test publishing locally, set `CARDORA_DEV_PUBLISH_ENABLED=true` and `SUPABASE_SERVICE_ROLE_KEY` in the server-only `.env.local`, restart `npm run dev`, sign in, save an invitation to My Invitations, and open it in the cloud editor. The publishing dialog validates and checks a custom slug; **Xuất bản thử nghiệm** is authorized only when both `NODE_ENV=development` and the server-only flag are set. The client-side flag cannot authorize publishing. Verify `/w/<slug>` signed out, then use Copy link, View published invitation, and Unpublish. Keep the service-role key in a restricted server environment only; never add it to client variables or source code. Check Supabase migration history before applying; do not rerun migrations that are already recorded as applied.

### Payment database foundation

Apply the existing migrations in order, then apply `20261211100000_payment_foundation.sql` with the Supabase CLI (`supabase db push` for a linked project, or `supabase migration up --local` for local development). Check migration history first. The new tables record orders and deduplicate provider events; only owners may read their orders and only the service role may write them or access events. Orders and events restrict deletion of their associated invitations, users, and orders to preserve payment records.

`src/lib/payment-repository.ts` is server-only. Callers verify payment status and transaction identity with payOS before invoking `recordVerifiedPayment`; it atomically checks the order code, link ID and amount, records the event, and marks the order paid. Cancelled or expired orders cannot be revived; late payments require reconciliation.

The server-only `preparePayment` service validates the authenticated owner's saved invitation, plan, slug, image limits and uploaded private assets. Apply `20261211110000_payment_preparations.sql` followed by `20261211120000_protected_preparation_assets.sql`. Preparation copies validated assets to the private `payment-preparation-assets` bucket, whose restrictive storage policy denies client access, and stores the protected paths in its immutable asset map. The original owner-writable assets remain separate. Existing preparations made before the latter migration cannot be attached to orders and must be prepared again. Unattached preparations expire after 30 minutes; linked reservations remain held until the paid order is fulfilled. A trusted scheduled server job can call `cleanupExpiredPreparationAssets()` from `src/lib/payment-preparation-cleanup.ts`; no job is installed automatically. It claims only expired or abandoned, unlinked batches and retains claims for retries, including delayed copies. Fulfillment copies protected assets to claim-specific paths in `invitation-assets` before atomic publication.

`POST /api/payments/create` accepts `{ "preparationId": "<uuid>" }` after authentication and same-origin validation. Apply `20261211130000_create_prepared_payment_orders.sql` before using it. It creates a **real** payOS link for the server-priced plan in both production and development. Repeated requests resume a saved pending link after checking payOS. If link creation or response persistence is ambiguous, the order and reservation remain held and no second create is attempted. The payOS lookup does not return the original checkout URL or QR code, so such orders require manual provider reconciliation; do not make a new preparation or payment until the original is resolved.

The payment dialog copies `accountNumber` from the PayOS create-link response as a string. PayOS virtual accounts may contain letters and leading zeroes. `/api/payments/prepare` reserves the checkout before a provider link exists; `/api/payments/create` returns its payment details. PayOS SDK 2.0.6 lookups omit the recipient account, so restored pending orders read it from the original saved VietQR payload, never from the rendered image or order code. Polling updates verified status separately and does not replace checkout account details. Clipboard fallbacks must place their temporary input inside the open modal to avoid the browser's inert background.

Confirming a plan after **Thanh toán & Xuất bản** immediately continues that checkout with the explicitly confirmed plan. Confirmation stays disabled while preparing and shows errors in place for safe retry through the same checkout handler. Merely selecting a higher plan still only changes the selection; keeping the current plan or closing confirmation does not create an order. Existing pending orders retain the recovery and verified-cancellation flow.

Apply `20261225100000_payment_transfer_details.sql` after the existing migrations before deploying the collapsible **Thông tin chuyển khoản** section. It adds owner-private `provider_transfer_details` and a service-role-only RPC that atomically stores the exact PayOS BIN, account holder, alphanumeric account number, amount and description with the original payment link. Stored details are checked against that order's code, link ID and amount when restored. Bank names resolve from the public `https://api.vietqr.io/v2/banks` directory by BIN; no payment or account information is sent to the directory. A directory outage leaves the bank name explicitly unavailable without stopping payment polling. Orders created before this migration do not have the original account holder/description and show incomplete-transfer guidance rather than invented details; do not recreate their links. The section is collapsed by default, and copying an amount uses the exact integer VND amount without display separators.

For the pricing update, apply `20261217110000_server_priced_payment_orders.sql` after all earlier migrations, then deploy the matching application promptly. Coordinate a checkout maintenance window: the migration disables the old order-creation RPC, so old application instances cannot create or resume checkout until the new version is deployed. The new server supplies prices from `src/config/publishing-packages.ts`; clients cannot supply amounts. Orders keep their original immutable amount, and provider verification continues to compare against that recorded amount. The migration does not rewrite orders, entitlements, or snapshots.

`POST /api/payments/cancel` accepts `{ "orderId": "<uuid>" }` with the same authentication and origin checks. Apply `20261211150000_atomic_payment_cancellation.sql` first. The server verifies payOS identity, final status and absence of payments before atomically recording cancellation and releasing the reservation. A 503 means the outcome needs reconciliation; retry the same order rather than creating a replacement. Orders without a persisted payOS link ID require manual reconciliation.

To exercise the editor checkout UI locally, apply the payment migrations in order, set `NEXT_PUBLIC_CARDORA_DEV_PAYMENTS=true` in `.env.local`, restart the development server and sign in to a saved invitation. Production checkout does not require this development flag. The development screen also creates real full-price payment links: **do not transfer money** when testing. The `/payment-test` page and `/api/payments/test` endpoints are development-only, and the free publishing bypass cannot authorize production. Existing unresolved or unfulfilled paid orders block another order for that invitation, including from other devices. The unique index migration will fail if such duplicate orders already exist; reconcile them before applying it.

The authenticated status endpoint and signed payOS webhook await fulfillment only after payOS confirms full payment and the verified payment is durable. The status response includes `weddingSlug` and `publicPath` only after publication is committed. A failed fulfillment leaves the order paid; the webhook returns 503 for retry.

`src/lib/payment-plans.ts` provides typed plan feature entitlements and requirement comparisons. `src/config/payment-entitlement-metadata.ts` records advertised template defaults and the minimum plan for animation, opening, and falling-effect presets. Invitation pricing uses currently enabled, rendered features and actual image counts, not the template's advertised tier or unused album capacity: Basic is 129,000 VND, Premium is 249,000 VND, and Luxury is 349,000 VND. Removing the last higher-tier feature automatically lowers the recommendation and publishing selection; enabling one raises them. The header follows the publishing selection, including bilingual Luxury selection. Requirement changes clear stale upgrade confirmations and server minimums; existing checkout orders and paid publication entitlements remain immutable. `src/lib/invitation-entitlements.ts` still reports unknown or unclassified items explicitly rather than assuming Basic. Preparation, checkout and fulfillment validate the applicable invitation requirements and derive amounts from server pricing; editor previews are not restricted. Regressions: `tests/invitation-requirements.test.mjs` and `tests/automatic-plan-e2e.mjs`.

Entrance preset selection immediately saves the effect for the selected section or the whole invitation, so its preview and pricing use the same configuration. Selecting a Basic preset for one section does not disable higher-tier effects in other sections, the opening, or falling effects. Disabled on-scroll gallery animations do not raise the required plan; their saved preset is retained for re-enabling.

The advanced entrance controls and enable checkbox honor the same selected scope as the preset grid. The header info icon lists all active higher-tier requirements and their exact section/settings paths, including inherited effects; the publishing dialog uses those same reasons. Development consoles log `[editor plan]` diagnostics with active effects/modules, actual image count and non-billable album settings, without invitation text or credentials. A dialog selection from an older requirements revision cannot override the live header price.

The Effects sidebar exposes “Hiệu ứng mở thiệp” directly, using the existing opening selector with Basic/Premium/Luxury labels. Selecting “Không có” saves `effects.opening: "none"` and removes the opening requirement without disabling unrelated effects.

Checkout preparation processes independent uploads, source checks and protected copies in batches of four, draining a failed batch before returning and never finalizing partially verified assets. An unchanged, explicitly saved editor revision skips a redundant draft write; the server still validates ownership, revision, current requirements, pricing and assets. Typed checkout requests query the appropriate reservation table directly. The optional cached bank directory has a 250 ms checkout budget and runs alongside durable link storage; failure leaves the validated QR, BIN and account information available, with a warning. QR rendering does not wait for payment-status polling. Successful prepare/create responses expose total `Server-Timing`; development `[checkout timing]` logs profile save, asset, database and provider stages without payment data or credentials. Real end-to-end latency still depends on uploads, database/storage region and PayOS availability; a sub-two-second result is not guaranteed.

The editor follows the website language, while demos and unpublished previews offer independent Vietnamese/English switching. Published Basic and Premium invitations are Vietnamese-only; a paid, active Luxury entitlement enables the invitation switcher. Apply `20261218100000_bilingual_invitation_entitlement.sql` before deploying this behavior. Selecting bilingual publishing requires Luxury; selecting the website language does not affect checkout.

Apply `20261211160000_payment_webhook_cancellation_guard.sql`, `20261211170000_payment_fulfillment_foundation.sql`, `20261211180000_payment_fulfillment_assets.sql`, and `20261211190000_payment_fulfillment_recovery.sql` in order, as well as all subsequent migrations. `GET /api/cron/payment-recovery` requires `Authorization: Bearer <CRON_SECRET>` and returns only `dispatched`, `completed`, and `pending` counts. Configure a long, random `CRON_SECRET` alongside the server-only Supabase service-role settings; never use a `NEXT_PUBLIC_` prefix or log the authorization header. A missing secret or recovery failure returns 503; invalid authorization returns 401.

To invoke manually on localhost, set the shell variable `CRON_SECRET` to the same value configured in `.env.local` without putting it in shell history, start the development server, then run:

```sh
curl --fail-with-body -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/payment-recovery
```

This performs real fulfillment for eligible orders; use only a controlled development environment for testing and do not transfer money. `vercel.json` schedules recovery once daily at 02:00 UTC, compatible with Hobby; Vercel may run it up to 59 minutes later. Daily recovery is a safety net, not prompt or high-volume recovery: at most 10 orders are dispatched per invocation, and Vercel does not retry failed cron invocations. For faster or larger workloads use a trusted external scheduler over HTTPS, or a more frequent schedule on a plan that supports it; monitor failed invocations and pending orders. Allow enough function execution time for sequential asset operations. Database dispatch leases and five-minute fulfillment claims allow later invocations to recover abandoned work; dispatch uses database-backed backoff, permits at most five automatic attempts per order in a 24-hour window, and excludes reconciliation-required orders. Paid orders and protected assets remain reserved on failure. Reconciliation cases require manual investigation. Never log scheduler credentials or protected asset paths. See [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing) and [cron security](https://vercel.com/docs/cron-jobs/manage-cron-jobs).

### Updating a paid invitation

Also apply `20261217103000_invitation_draft_revision_consistency.sql` once after `20261217090000_invitation_republication.sql`. Do not rerun the first migration on a database where it has already been applied. Publication and metadata backfills advance `updated_at` without changing draft history; cloud editors must load `draft_revision`, and draft saves compare that token instead. The corrective migration makes changed draft tokens strictly monotonic even for transactions that started before another writer. Publication still checks the authoritative row timestamp returned by the latest save, together with its draft revision.

Manual saves and re-publication are serialized: re-publication waits for any in-flight account save, saves the latest inputs, then uses that save's response. No account auto-save timer exists in the editor; local device-storage writes continue and are detected during publication. Account save requests are blocked until publication finishes. A genuine conflicting draft stays on the device, with a link to open the account version in a separate tab for comparison; no remote changes are silently adopted. Development diagnostics include only operation, expected/actual revisions, status and database error code.

Apply `20261217090000_invitation_republication.sql` after all previous migrations, in development and production, before deploying the re-publication editor. It adds private draft/publication revision timestamps and immutable re-publication asset reservations; it does not change payment snapshots, payment history, entitlement duration, invitation IDs, RSVP records or guestbook records.

An owner with a published invitation and an active paid entitlement uses **Xuất bản lại** to save the latest draft and replace the public snapshot, or **Cập nhật đường dẫn** to change only the URL. **Xem thiệp cưới** opens an unchanged publication. The dedicated update dialog costs **0đ**, keeps the purchased plan and original expiration, and confirms that changing the slug makes the old link stop working. There are no historical URL redirects. Older publication revisions are verified against the exact protected payment snapshot; revisions that cannot be verified are conservatively treated as unpublished changes until re-publication succeeds.

`GET /api/invitations/:id/publication` returns owner-only, uncached publication state. `POST /api/invitations/:id/republish` validates same-origin authentication, ownership, the existing paid plan and all current feature/image requirements, copies assets to protected destinations, then commits the snapshot, slug and asset grants through a revision-checked transaction. Failed updates preserve the previous public snapshot. Public paths for both the old and new slug are invalidated after commit; the public reader remains uncached and expiration-aware. No PayOS request or payment mutation is made. Failed asset copies may leave private reserved objects; they are not public and must not be deleted while referenced by a current snapshot.

### Production payment configuration

Before deploying, configure Vercel Production environment variables: `APP_BASE_URL=https://cardora.vn`, `NEXT_PUBLIC_SITE_URL=https://cardora.vn`, `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and a strong `CRON_SECRET`. The `NEXT_PUBLIC_*` values are public; keep all credentials server-only. Configure the production Supabase project's authentication URLs, schema, private buckets and service-role access. Register `https://cardora.vn/api/payments/webhook` in payOS using matching credentials after the approved deployment. Set `CRON_SECRET` in Vercel before deployment so Vercel sends the bearer header; redeploy after changing it and monitor the job. Checkout rejects missing credentials and non-HTTPS production origins. Verify the live provider and Supabase setup separately before accepting customer payments; never test against production by creating payment links or mutating production records.

### Google and Facebook sign-in

OAuth uses Supabase's PKCE flow and its cookie-based session. No provider secret belongs in `.env.local` or client code. Use separate provider credentials and Supabase projects for development and production where practical.

1. In Supabase **Authentication → URL Configuration**, set the Site URL to your application origin and add `http://localhost:3000/auth/callback\?**` and `https://YOUR_PRODUCTION_DOMAIN/auth/callback\?**` to the redirect allow list (replace the production domain; use the actual local port). The escaped `?` matches the callback's literal query separator and `**` matches its `next` parameter; the path remains restricted to this callback. Add equivalent patterns for other deployed origins. Keep the existing email template setup above.
2. In [Google Cloud](https://console.cloud.google.com/auth/overview), create/select a project and configure **Google Auth Platform → Branding, Audience and Data Access**. Configure the `openid`, `userinfo.email` and `userinfo.profile` scopes, add test users while the app is in testing, and complete Google's verification/publishing requirements before public use. Under **Clients**, create a **Web application** OAuth client; add `http://localhost:3000` and `https://YOUR_PRODUCTION_DOMAIN` as authorized JavaScript origins. Add the **Supabase provider callback URL** copied from Supabase's Google provider settings as an authorized redirect URI, normally `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`. Save the client ID and secret.
3. In [Meta for Developers](https://developers.facebook.com/), create an app with the Facebook Login/authentication use case. Under **Use Cases → Authentication and Account Creation**, ensure `public_profile` and `email` are available for testing; follow Meta's app review, privacy policy, data-deletion and live-mode requirements for public use. In **Facebook Login → Settings**, add the Supabase Facebook provider callback URL (normally `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`) to **Valid OAuth Redirect URIs**. Copy the App ID and App Secret from **Settings → Basic**.
4. In Supabase **Authentication → Sign In / Providers**, enable Google and Facebook and enter each provider's ID and secret there. Enable signups if new users may register. The application does not request additional scopes or merge accounts itself; Supabase applies its [identity-linking rules](https://supabase.com/docs/guides/auth/auth-identity-linking). Test with provider test users before publishing.

Google and Meta redirect to Supabase's `/auth/v1/callback`, **not** to the application's `/auth/callback`; Supabase then redirects to the allowed application callback. For a local Supabase CLI instance, use its provider callback (typically `http://127.0.0.1:54321/auth/v1/callback`, or the exact URL shown by the local setup) in the provider console, and configure its provider secrets server-side. The app callback and the browser that started login must use the same origin so the PKCE verifier cookie is available.

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run start
```

`typecheck` generates Next.js route types before running strict `tsc --noEmit`. Production builds self-host the Google Fonts through `next/font`; the first build needs access to Google's font servers. Photographs are bundled locally and optimized with `next/image`, with responsive `sizes`, lazy loading and visible load-failure states.

For the production-preview browser suite:

```bash
npx playwright install chromium
npm run build
npm run test:preview
```

The browser runner starts the production server on `127.0.0.1:3100` (or reuses an existing local server there). Stop any previous production server before rebuilding after application edits; reusing a process from an older build can serve stale manifests. Traces are retained on failure under ignored `test-results/`.

## Validation performed

| Check | Result |
| --- | --- |
| `npm run lint` | Passed, no ESLint errors |
| `npm run typecheck` | Passed, no TypeScript errors |
| `npm run build` | Passed, all required routes generated |
| `npm test` | Passed, 40 checks including gift migration/recipient visibility/image validation, original WAV/registry and legacy music preservation, calendar/lunar/timezone/ICS/Maps/gallery calculations, plus real Chromium audio/IndexedDB lifecycle checks |
| `npm run test:preview` | Passed, 72 Chromium cases covering existing modal/animation/module regressions, all nine standalone/modal/editor music-and-gift journeys, persisted uploads, original-image download, clipboard, dialog focus/backdrop/reduced motion, native autoplay rejection and manual-pause preservation |
| Chromium production smoke checks | Passed: 12 concrete desktop pages, eight mobile pages at 375px and 320px, localized unknown-slug recovery |
| Playwright + axe WCAG A/AA checks | No automated violations on 12 desktop pages and eight mobile pages |
| Animation upgrade accessibility | No automated WCAG A/AA violations in 36 combinations: all nine templates, opening/content states and 375px/1440px widths |
| Shared-module accessibility | No automated WCAG A/AA violations in 40 production audits: all nine templates in content/lightbox states at 375px and 1440px, plus both new editor panels at both widths; calendar/venue/gallery screenshots reviewed |
| Gift accessibility | No automated WCAG A/AA violations in 20 scoped production audits: nine gift dialogs at 375px/1440px and the gift editor at both widths; original illustration contact sheet and responsive dialog screenshots reviewed |
| Demo interactions | Passed: filtering, live iframe preview, editor persistence, section visibility, venue maps, RSVP, temporary guestbook submissions, gallery keyboard controls, direct music playback and mobile navigation |
| Recovery and accessibility edges | Passed: malformed/blocked storage, expired RSVP deadline, zero-clamped countdown and reduced motion |
| Upgrade journeys | Passed: canvas drag, repeated resize/rotation, undo/redo, keyboard movement/sorting, cover save/load, personalized links, guest send flags and local RSVP CSV |

The live-preview suites live in `tests/*.spec.ts`; Playwright is a development-only dependency. `tests/wedding-music.spec.ts` and `wedding-music-fixture.ts` observe native `Audio` instances without mocking successful media playback or intercepting audio responses. They check real MP3 responses, assigned sources/durations, increasing `currentTime`, pause/resume, default 100% volume and looping, editor volume/loop changes, native loop wrap/end, vinyl state, continuing playback through albums/gifts/wishes/hearts, single ownership, switching, close cleanup and persisted Blob playback. All nine editors exercise the eight-track library, default and replacement playback, saved track refresh, gift heading/recipient edits and the actual renderer iframe. `tests/wedding-autoplay.spec.ts` disables trace snapshots and launches Chromium with document-activation-required autoplay and media-engagement bypass disabled; it waits for an actual native `NotAllowedError` before querying locators (CDP evaluations can otherwise grant activation), then verifies one-tap playback and no automatic restart after manual pause.

`tests/wedding-gifts.spec.ts` checks validated image uploads, unchanged downloaded bytes, bank-text persistence, one-recipient visibility, copy, close/backdrop/Escape, focus trapping/restoration, 320px overflow, reduced motion and non-demo hiding. It uses clearly non-payment text and a photograph to exercise image storage/download, not a fabricated banking QR. Headless Chromium mutes physical speaker output; native decoding/media timing still run. WebKit, Firefox, physical devices, audible speaker quality and exhaustive heap/leak profiling were not manually verified. Earlier storefront/regression checks and additional axe audits used temporary tooling outside the application. Map browser tests intercept Google embed requests with explicitly fictional responses; actual third-party availability is not asserted. Automated checks supplement, but do not replace, manual accessibility and real-device testing.

## Routes

| Route | Experience |
| --- | --- |
| `/` | Invitation-led storefront, filters, popular templates, editor, personalized guest and RSVP demonstrations, pricing and FAQ |
| `/templates` | Marketplace with category filters, search, sorting and responsive previews |
| `/templates/[slug]` | Read-only template showcase, interactive phone demo, pricing/features, direct Editor and full-demo links |
| `/demo/[template]` | Full interactive wedding invitation |
| `/thumbnail/[template]` | Silent, inert registry-rendered invitation for the active desktop card hover |
| `/editor/[template]` | Continuous invitation editor with inline text, image tools and the existing wedding-information editor |
| `/editor/[draftId]` | Independent local wedding draft; the same route also retains legacy template-slug editor URLs |
| `/dang-nhap`, `/dang-ky`, `/quen-mat-khau`, `/dat-lai-mat-khau` | Optional Supabase email/password and Google/Facebook account flows |
| `/thiep-cua-toi`, `/tai-khoan` | Authenticated invitation management and account pages |
| `/w/[slug]` | Public rendering for published invitation snapshots with server-submitted RSVP |
| `/pricing` | Three proposed packages: 199,000 / 399,000 / 799,000 VND |

Available slugs: `hy-su`, `the-eternity`, `dear-love`, `love-letter`, `our-film`, `just-married`, `the-vow`, `secret-garden`, `amour`. Unknown slugs return a localized not-found screen. App-level loading and error boundaries provide accessible feedback.

### Coordinated color variants

Every existing catalog swatch resolves through `src/lib/template-themes.ts` to a named, coordinated set of semantic colors. Cards keep independent selections; keyboard/touch-accessible swatches update the cover and the single silent hover renderer. Detail keeps the selected ID in the validated `theme` query parameter, including Back/Forward history. Same-origin, source/session/template-validated messages update existing phone and hover frames without reloading them, preserving scroll position, music, wishes and animation state.

Shared catalog cards use a 3:4 outer preview with 16px corners, a 10px inset and 10px inner corners across Homepage, collections, recommendations and saved templates. Desktop hover scales only the clipped inner preview to 1.03 over 300ms with a subtle frame shadow; card widths and grid positions stay unchanged. Reduced-motion and touch previews remain static. Invitation, Editor and Demo dimensions are unaffected.

The homepage collection alone uses a lightweight horizontal carousel: four cards
from 1024px, three from 640px, 1.5 below 640px and 1.2 below 375px. Mobile
previews scale a fixed 390px composition proportionally, with compact badge and
action strips outside the invitation and tighter gutters/metadata. It scrolls continuously right
to left at 18 pixels per second, with matching leading/trailing cards for seamless
looping, arrows, position indicators and touch swipes. Motion pauses immediately
on card hover and resumes from the same offset without a delay. It also pauses on keyboard focus,
touch, hidden documents and offscreen collections, and has an explicit pause
control. Category changes reset the position; color choices stay synchronized
across loop copies. Reduced motion disables autoplay, looping and transitions.
Collections too short to scroll also disable autoplay and looping. `/templates`,
category pages and detail recommendations retain the existing grids.

Only the homepage collection uses the burgundy silk-gradient showcase, centered
ivory heading and pill filters. Its content grows to 1440px, with side arrows when
space permits; lightweight CSS lighting and the existing floral SVG stay at the
outer corners. Cards retain their actual covers, prices, plan badges and swatches.
The ivory collection CTA links to `/templates`; both languages and reduced motion
use the same responsive components without changing the hero or header.

Detail, modal, Demo and Editor links carry the selection. Only a genuinely new draft is initialized from that query; existing local presentation, content, assets and project names are not overwritten. New UUID drafts store the variant in their existing wedding record. Editor's **Trang bìa** tab can explicitly change `WeddingPresentation.themeVariant` through the normal autosave path. Missing or unknown IDs resolve to the original design. Per-element text styles, owner accent colors and explicit live-wishes settings take precedence. Tokens are scoped to invitation/cover roots, never storefront chrome; photographs, geometry and prices are unchanged. The shared renderer also powers `/w/[slug]` for invitations published through the development-only test flow.

Cover background settings adjust the image independently from the color overlay and content. New backgrounds use the invitation's primary color automatically; choosing an overlay swatch or HEX color switches to a custom overlay. Existing saved overlay colors remain unchanged until edited. Reset restores the template's default background settings without changing invitation content.

Cover uses `resolveInvitationTheme` in `src/lib/invitation-palette.ts` to display the resolved primary, decorative and background colors, with **Màu tùy chỉnh** instead of a preset name when customized. Presets, the color picker, HEX input and reset are grouped under **Màu chủ đạo của thiệp**. Choosing a preset clears the saved custom accent; choosing a custom color clears the preset; reset restores the current template's original palette. These changes autosave without overwriting pending Information fields. Each template keeps its own cover and photograph layout; an additional background photograph appears only when the user has selected one. Saved overlay opacity and positioning remain authoritative for that image. Legacy brightness and blur values are retained in saved documents but no longer filter cover images. `tests/cover-published-theme.spec.ts` verifies the same resolver through `/w/[slug]` using the local mock Supabase build (`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3197`).

Template Detail contains no personalization forms or modal-preview triggers. **Tạo thiệp miễn phí** goes directly to `/editor/[template]`, resuming that template's existing local draft or rendering defaults immediately. **Mở demo trực tiếp** opens a read-only standalone demo with an invitation cover and an internal `returnTo` route; it excludes customer draft content and editing controls. Guest interactions use preview-scoped storage. Related cards link to their Detail pages.

Standalone demos and full editor previews show a shared opening cover once per page viewing session. It reflects the selected invitation's colors, couple, date and cover image; opening unlocks scrolling, starts the existing music controller and mounts the invitation effects and interactions. Quick previews, template details and the editor canvas render immediately. Navigating away releases the scroll lock; opening a new page session shows the cover again. There is no published invitation route in this local demo.

Standalone demos share a sticky header with **Quay lại**, the template name and **Bản xem trước**, **Chỉnh sửa**, and **Xuất bản**. Detail and Editor demo links carry an explicit return route; only the corresponding template Detail or current template/draft Editor path is accepted, with external or mismatched routes falling back to Detail. Editing returns to the existing local draft without resetting assets or settings. The standalone Demo dialog can inspect proposed packages but cannot publish. The cloud editor dialog supports publishing only when the development flag is on; no payment handler is connected. Opening/closing the dialog does not remount the invitation or stop music; auto-scroll suspends while it is open and retains its play/pause state. Embedded phone/modal/editor previews have no Demo header.

The shared editor displays the entire invitation as a continuous page centered on a light-gray workspace. The existing renderer iframe grows with its content, with no internal vertical scrolling or device frame. The workspace owns invitation scrolling; the header, personalization panel, and quick-image strip remain accessible outside it. Mobile canvases fit the available width, and zoom is capped to prevent horizontal scrolling. Template viewport-based cover proportions are retained independently of the full document height; falling effects and image controls follow the visible workspace, and scroll-linked animations track its position.

The **Thông tin** tab is the single editor for personal information, the main wedding date, and ceremony names, individual dates, venues, addresses, and Google Maps links. Date inputs display and interpret Vietnam time (`Asia/Ho_Chi_Minh`), not the device timezone; timezone selectors are not exposed. Changed dates save this timezone internally. Opening or saving an unchanged date preserves the original timestamp (including seconds) and legacy timezone metadata; editing a venue, resolving a map, or reordering events does not migrate existing dates. Existing invitations continue rendering their saved timezone until their date is explicitly changed. The existing event forms retain add, edit, save, delete, and reorder actions. **Tiện ích** contains branding, RSVP, **Lịch & đếm ngược** (lunar-date visibility, countdown, calendar style/animation), and map/venue-image display controls, not duplicate content forms. Both consume the same draft and presentation records. Mobile content scrolls inside the existing bottom sheet; focused fields follow visual-viewport keyboard resizing while the panel header and tool navigation stay outside the content scroll area.

**Nội dung hiển thị** is the last section in **Tiện ích**, after all configuration and section-layout controls. Its original checkbox order, badges, persistence and preview navigation are preserved. RSVP and countdown visibility are controlled there only; their duplicate toggles have been removed. Changing visibility saves only visibility changes and retains unsaved personal information.

The RSVP ceremony-selection checkbox in **Nội dung hiển thị** is opt-in. When enabled, guests choose from the visible ceremonies in the saved invitation; missing settings default to off. The selection setting is saved in the presentation snapshot, so changing a draft does not change an existing publication. Apply only the new `20261224100000_rsvp_ceremony_configuration.sql` migration after the existing publication guest-isolation migration and before deploying this RSVP update: it makes the publication-scoped RSVP RPC respect that setting, validates selected events and the saved deadline, and preserves existing responses. Do not rerun already applied migrations.

Overflow containment belongs to `.editor-app` and its workspace, not a document-level `body:has(.editor-app)` rule: Next.js can retain hidden Editor DOM after navigation. Retained Editors must not lock storefront scrolling. `tests/editor-home-navigation.spec.ts` covers five client-navigation cycles on desktop and mobile, document/workspace scrolling, Homepage image decoding, hover previews, retained project names, publishing dialogs, Back/Forward and silent Homepage playback.

The editor image panel lists gallery, hero or saved-cover, couple portrait, story, configured venue and gift images, and Moonlit Garden's reception photograph. Select an image from the panel, quick strip, or editor preview; panel and strip selection scroll the workspace to that image and reveal its editing controls. Replace it with a JPEG, PNG, WebP, HEIC, or HEIF file, or choose an existing upload. Gallery, venue, and gift sources remain in the local presentation; hero, cover, portrait, story, and Moonlit reception replacements use a separate per-draft, per-occurrence override map. Images remain in the existing device-local IndexedDB repository, and replacement undo/redo is available during the editor session. Uploads are validated by type, signature, decodability, size, and pixel count; they are not stored as base64 in localStorage. The library does not delete assets because references across drafts are not tracked.

Decorative CSS/SVG artwork and backgrounds outside the hero do not yet have editable image targets; selection handles are visual indicators, not resize controls. Existing venue, gift, and gallery form controls remain available. Publishing uploads custom images and music from the current device to the private bucket; a local upload unavailable in IndexedDB will stop publishing and must be selected again.

The cover tab uses the invitation preview and provides a separate hero background with device-local image upload and visual settings. Older saved artwork remains active until the user switches to the template cover; its data and editable text layers are retained. Template-specific foreground decorations remain unchanged.

### Inline text editing

All nine templates share `InvitationText` for cover copy, names, section headings, couple introductions, story milestones, ceremony details, album captions, RSVP labels, gift messages, and footer copy. Single-click text to select it and open the right-hand **Văn bản** inspector; double-click to type on the canvas. Vietnamese composition is supported. Blur or Ctrl/Command+Enter confirms inline edits; Enter also confirms names, while Escape cancels. Multiline content keeps its line breaks. Blank workspace clicks clear selection; selecting an image opens the existing image controls instead. On narrow screens the inspector is a dismissible overlay.

The inspector supports content, existing Vietnamese-compatible fonts, emphasis, alignment, colors, opacity, spacing, flow-based dimensions, borders, text shadows, and the existing entrance-animation presets. Font previews reuse the site's loaded font families without adding font downloads. Resetting styles leaves personalized content intact; resetting content requires the separate explicit action. Selection handles indicate bounds; they are not drag-to-resize controls.

Optional `WeddingPresentation.textElements` stores independent per-element styles, static copy, and animation settings. IDs are explicit semantic identifiers such as `hero.bride`, `story:meeting:title`, and `gallery:<image-id>:caption`, never DOM positions or displayed strings. New story milestones must supply an immutable `id`; the three original milestones retain fixed legacy migration identities. Template defaults are not mutated. `textFields` extends personalized introductions, story copy, closing messages, and the RSVP deadline. Names and the headline update the existing draft fields; events, gallery captions, and gifts update their existing structured presentation data. Generated date/calendar/countdown text edits its source date in the inspector rather than replacing calculated output.

Text edits autosave through the existing per-template or UUID draft storage and render in personalized Demo using the same renderer. Undo/redo is session-local and groups continuous changes to the same control within 900ms. History checks for changes from other tools before applying a snapshot; dirty personalization forms must be saved before inline content editing. Malformed stored data is not overwritten, and failed writes display an error and may be retried. Default Detail/thumbnail showcases intentionally show template defaults and never editing controls. Publishing remains disabled in this local demo: no public customer publication lifecycle can be exercised.

`tests/text-editor.spec.ts` covers shared IDs across all templates, multiple-section selection, Vietnamese composition/cancel, canonical fields, independent style groups, reset/undo/redo, UUID Demo return, saved cover layers, image replacement, storage recovery, personalization synchronization, and 320px layout. `tests/invitation-text.test.mjs` covers optional schema migration, CSS validation, semantic IDs containing colons, immutable defaults, and structured deadline calculations.

The editor's **Hiệu ứng → Hiệu ứng rơi** panel controls falling particles for each local invitation. Preset, visibility, density, speed, size, opacity and looping save with the presentation and update its live preview immediately; falling-setting undo and redo last for the editor session. The overlay is confined to the invitation viewport, does not intercept input, pauses in hidden tabs and honors reduced-motion preferences. Guests see no particle configuration controls; sending a wish may still trigger a brief heart reaction.

The falling overlay is a direct child of the shared invitation root, outside every template section. In the continuous editor it inherits the root's visible-workspace top and height, so particles stay over the current calendar, gallery or closing section without using the full iframe/document height. Scrolling updates viewport coordinates without remounting particles or resetting their animation clocks. Detail, demo and published invitations use the same fixed overlay within their own browser/iframe viewport; clipping and `pointer-events: none` keep decorations out of the editor UI and all interactions available.

The Effects sidebar opens separate entrance, continuous and falling panels. Entrance preset cards preview on the selected section without saving until **Áp dụng**; the detailed entrance controls save as they are edited. Continuous motion is stored separately per section so it can play alongside entrance and falling effects. Previewing a section does not scroll to it; choose a visible section in the canvas to see its preview.

With Cache Components enabled, a missing dynamic slug can render the not-found page after streaming has started; Next.js then keeps HTTP 200 and injects `noindex`. This is distinct from an unmatched route's HTTP 404.

## Project structure

```text
src/
  app/                         App Router pages, metadata, boundaries, global styles
  components/
    site-shell.tsx             Brand, responsive navigation and footer
    template-collection.tsx    Category filtering and interactive previews
    template-card.tsx          Data-driven marketplace miniatures
    templates/
      TemplatePreviewProvider.tsx  Shared open/close state and thumbnail triggers
      TemplatePreviewModal.tsx     Native dialog, focus/scroll lifecycle and iframe handshake
      MobilePreviewFrame.tsx       Real mobile iframe, skeleton and failure/retry state
      TemplatePreviewControls.tsx  Automatic scroll, restart and full-demo controls
      TemplatePreviewQRCode.tsx    Real standalone-demo QR and clipboard action
      TemplatePreviewActions.tsx   Favorites, details and independent draft creation
    wedding-editor.tsx        Local draft customization
    product-demos.tsx         Editor, guest invitation and RSVP/CSV demonstrations
    atelier/
      canvas-editor.tsx       Accessible layer controls, ordering and gestures
      artwork.tsx             Shared cover renderer and WeddingData bindings
      workspace.tsx           Draft-aware editor with explicit local save/load
      text-selection.ts       Shared iframe text selection, inline editing and IME lifecycle
      text-editor.ts          Canonical text autosave and grouped session history
      DraftEditorLoader.tsx   Validated browser-local draft-ID resolution
    pricing.tsx               Shared pricing display
    ui.tsx                    Reduced-motion entrance and optimized photos
    wedding/
      templates.tsx           Three original layout compositions
      collection-templates.tsx Six additional original invitation compositions
      animation/              Motion surfaces, profile context, openings, parallax and original SVG wedding car
      effects/                Bounded reactions, decorative particles and floating demo wishes
      music/                  Floating player, single-owner audio lifecycle and music controls
      gifts/                  Nine original vector gifts, bounded reveal particles and accessible recipient dialogs
      modules/                WeddingCalendar, WeddingVenues, WeddingGallery and local/optimized ModulePhoto
      sections.tsx            Shared couple, story, events and closing sections
      interactions.tsx        Countdown, RSVP, guestbook, gallery and shared gift integration
      experience.tsx          Draft-aware, registry-based template renderer
      InvitationText.tsx      Same-tag text renderer with per-element styles and animations
      WeddingDemoRoute.tsx    Embed/query resolution and isolated draft-demo lookup
      DemoPlaybackController.tsx  Opening, auto-scroll/restart lifecycle and validated messaging
    editor/
      AnimationSettings.tsx   Shared per-section and per-layer animation controls
      TextEditorPanel.tsx     Contextual content, typography, layout and effect controls
      WeddingEffectsSettings.tsx Global opening/effect controls
      WeddingDocumentSettings.tsx Auto-saved presentation and actual-renderer live iframe
      MusicSettings.tsx       Licensed-library discovery and authorized local uploads
      GiftSettings.tsx        Recipient details, validated local QR/avatar uploads and gift-opening preview
      WeddingModuleSettings.tsx Event/venue/calendar editing, sortable uploads and gallery controls
      WeddingTemplateSwitch.tsx Content-preserving local draft template switching
  config/
    animation-presets.ts     Twenty validated, configurable presets
    template-animation-profiles.ts Nine distinct template motion profiles
    music-library.ts         Music metadata, categories, per-template MP3 defaults and demo flag
  lib/
    wedding.ts                WeddingData interface, mock fixture and formatting
    catalog.ts                Marketplace metadata, themes and proposed plans
    template-registry.ts      Slug-to-renderer registration
    draft.ts                  Initial draft and immutable WeddingData merging
    demo-store.ts             Validated localStorage adapter and Zod schemas
    atelier.ts                Artwork schema, immutable state and undo/redo history
    preview-message-types.ts  Origin/source checks, strict protocol and demo namespaces
    template-schema.ts        Registered template slug validation
    template-preferences.ts   Favorite schema and immutable toggle
    wedding-drafts.ts         Versioned complete WeddingData draft records
    wedding-document.ts       Versioned WeddingDocument presentation schema and migration defaults
    invitation-text.ts        Text schemas, semantic bindings and independent style projection
    wedding-audio.ts          Validated audio settings and IndexedDB Blob repository
    wedding-wishes.ts         Shared text validation, record cap and demo cooldown policy
    wedding-modules.ts        Event/image/settings schemas, Maps validation, module profiles and ordering
    wedding-calendar.ts       Monday-first grids, lunar labels, IANA conversion and ICS/Google exports
    wedding-images.ts         Image byte/MIME/dimension validation and IndexedDB Blob repository
    wedding-gifts.ts          Canonical gift/recipient validation, style registry and safe visibility
public/images/                Bundled, reusable stock wedding photography
tests/atelier.test.mjs         Node unit tests for the artwork state model
tests/preview.test.mjs         Protocol, storage and draft unit tests
tests/template-preview.spec.ts Production Chromium acceptance suite
tests/wedding-animation.spec.ts Nine-template, effects, editor and uploaded-audio acceptance
tests/animation.test.mjs       Presets, profile distinction, migration and wishes
tests/music.test.mjs           Audio validation, ownership, decoding and IndexedDB failures
tests/wedding-music.spec.ts    Real native audio in all nine standalone/modal designs and persisted uploads
scripts/generate-demo-music.mjs Reproducible original oscillator-based instrumental, no external samples
public/music/demo/             Playable WAV and CC0 dedication/provenance
tests/wedding-modules.test.mjs  Calendar/timezone/ICS/Maps/gallery/migration/plan regression checks
tests/wedding-modules.spec.ts   Nine-template modules, uploads, live editing and switching acceptance
tests/wedding-gifts.test.mjs    Nine-style migration, supplied data preservation and recipient validation
tests/wedding-gifts.spec.ts     Uploads, original downloads, clipboard and accessible gift dialogs
```

### Shared data and adding templates

`WeddingData` includes couple information, ISO dates with explicit time zones, family events, story milestones, gallery, theme, music, RSVP, guestbook, gifts and a visibility flag for every section. Templates receive `{ data, storageKey }`; no customer names, dates or banking details are embedded in their components.

Each design has its own hero markup, section order and responsive composition:

- **Hỷ Sự:** red-and-gold ceremonial invitation, double-happiness seal, oriental lattice, symmetrical portraits and circular story images.
- **The Eternity:** immersive photographic hero, champagne palette, arched portraits and a large luxury gallery.
- **Dear Love:** split editorial letter, staggered photographic story and asymmetrical gallery, with a compact event-list layout.
- **Love Letter:** handwritten paper letter and tilted keepsake photograph; 3D envelope and rose-petal transitions.
- **Our Film:** widescreen letterboxed photography, film grain, filmstrip gallery, Ken Burns and scroll parallax.
- **Just Married:** illustrated travel ticket, original SVG car following a curved road between family names, heart trail and drawn date circle.
- **The Vow:** magazine masthead, asymmetric two-page spread, clipping, page transitions and editorial parallax.
- **Secret Garden:** arched portrait framed by original botanical SVG foliage, blooms, petals and butterflies.
- **Amour:** overlapping handwritten note and photograph, original drawn ribbon and soft romantic reveals.

To add another template:

1. Extend `TemplateSlug` and add its metadata/default theme in `lib/catalog.ts`.
2. Implement a renderer accepting `WeddingTemplateProps`; reuse the shared sections and interactions.
3. Register the renderer in `lib/template-registry.ts`, add its centralized motion profile, `moduleProfiles` entry in `lib/wedding-modules.ts`, default music and `templateGiftStyles` entry in `lib/wedding-gifts.ts`, and scoped styles.

Routes and static parameter generation use the catalog automatically. The core `WeddingExperience` renderer does not need changing.

### Local customization and interactions

The detail-page form retains its compatible names, headline, date, initial venue, accent and visibility controls. Open `/editor/<slug-or-draft-id>` for the full event/calendar/maps/gallery/music panels. Legacy date changes shift the existing event timeline rather than collapsing independent ceremonies onto the same date; the RSVP deadline retains its relative interval. Once the full document owns dates/events, the legacy fields are hidden and link to the authoritative panel. Accent text and button text use readable contrast choices.

- Drafts: `hy:draft:<template-slug>`.
- RSVP: `hy:<template-slug>:<wedding-id>:rsvp`.
- Guestbook: shared in-memory renderer session; no new localStorage records.

Draft and RSVP writes are validated, scoped to the current template and saved **only in the current browser/origin**. Reloading retains them; deleting browser storage removes them. Guestbook test submissions are temporary, shared between the floating feed and full history, and disappear on reload; old guestbook storage is left untouched but is not loaded. No RSVP or message is transmitted. Storage denial, malformed data, invalid submissions and full storage have visible recovery messages. Restore the sample via the demo toolbar; guestbook and RSVP have separate controls to clear local submissions.

Demo RSVP responses contain a guest name, attendance decision, guest count and affiliation, plus selected visible ceremonies when explicitly enabled; they are saved only in the current browser. Published invitations use the public RSVP API and owner-only dashboard described above; editor and demo submissions remain local.

Gift sections use an original illustrated box rather than exposing QR codes on the page. A 650ms ribbon/lid/particle reveal opens a native modal; reduced motion or disabled animation opens it immediately. Each template has a distinct traditional box, wax-sealed envelope, pastel parcel, film box, wedding car, monochrome editorial parcel, botanical basket, heart box or champagne gift. No banking QR is generated from the legacy `qrPayload`: demo recipients use an explicitly non-payment heart placeholder, without invented bank names or account numbers.

The **Quà mừng cưới** panel configures the heading/description, style, animation, independent bride/groom visibility, names, avatars, bank/holder/account text and uploaded QR images. `WeddingDocument.giftSettings` is canonical once edited; missing settings migrate from legacy `gift.enabled`, `gift.message`, optional supplied `gift.recipients` and the couple, without changing the saved legacy payload. Existing document settings and local asset IDs survive template switching. Non-demo recipients require a name, bank, holder, account number and QR image; the gift section disappears when none is configured. The existing section-visibility setting also remains respected.

QR and avatar uploads reuse the shared 50 MiB JPEG/PNG/WebP/HEIC/HEIF optimization pipeline and IndexedDB image repository. QR images render with `object-fit: contain`, preserve their margins and download as the stored optimized Blob bytes. This checks **image validity, not bank QR semantics or ownership**: customers must scan and verify their own code in their bank app, especially after image optimization. Local images are device/origin-only and can disappear if storage is cleared or evicted. Replaced successful assets are not automatically deleted because other local drafts may still reference them.

The music registry includes seven demo-only MP3s, two user-supplied bundled MP3s, and a generated CC0 test instrumental. Template assignments apply to new invitations; existing selections remain intact. Publication does not change the selected track. Guests see one floating vinyl toggle; configuration remains in the editor.

### Original test music

`public/music/demo/ngay-chung-doi.wav` is a 26-second mono, 44.1 kHz, 16-bit PCM instrumental (2,293,244 bytes). Its arpeggios, melody, envelopes and echo are synthesized from mathematical oscillators; no recordings or samples are downloaded. The composition and recording are dedicated to CC0; provenance is included in `public/music/demo/LICENSE.txt`. Regenerate the exact asset with:

```bash
node scripts/generate-demo-music.mjs
```

`templateDefaultMusic` in `src/config/music-library.ts` assigns the following defaults:

| Template | Default file |
| --- | --- |
| The Moonlit Garden | `public/music/Marry You.mp3` (Bruno Mars) |
| Hỷ Sự | `public/music/Đám Cưới Trên Đường Quê.mp3` |
| Love Letter | `i-do.mp3` |
| Dear Love | `cham-em-mot-doi.mp3` |
| Our Film | `love-paradise.mp3` |
| Just Married | `ngay-dau-tien.mp3` |
| The Vow | `ta-la-cua-nhau.mp3` |
| Secret Garden | `When-You-Tell-Me-That-You-Love-Me.mp3` |
| Amour | `Beautiful-In-White.mp3` |
| The Eternity | `love-paradise.mp3` |

The editor labels the seven MP3s “Chỉ dùng thử”. The original WAV remains registered under its existing ID and is available for Basic, Premium and Luxury. Existing documents, including disabled music and selected uploads, are not overwritten. Older saved documents without a music field still migrate to disabled/manual playback.

The two bundled defaults use `demo:marry-you` and `demo:dam-cuoi-tren-duong-que`. Quick Preview, Detail, Demo, and new Editor invitations share these assignments; the Music panel selects them automatically. They resolve directly to the supplied local files, without requiring managed-library uploads or substituting another song. The supplier is responsible for recording usage rights; these files are not covered by the generated instrumental's CC0 dedication.

**MP3 rights are not verified.** The seven supplied MP3s are kept outside the public directory and served only by the development server. Apply `20261217100000_admin_music_library.sql` before deployment, then use **Quản lý nhạc** in the admin dashboard to upload a recording for its existing ID, document and confirm distribution rights, and activate it. Active tracks are served from private storage through a no-store endpoint; deactivation takes effect on subsequent requests. Production deployments must not expose `private/demo-music`. No alternate soundtrack is substituted. The CC0 dedication applies only to the generated WAV. For customer uploads, the owner's permission confirmation is stored with the audio metadata.

The renderer attempts playback once when a configured automatic track is prepared. If native policy rejects playback, the invitation remains visible and the player retries after a permitted interaction; the vinyl button can also start the track. There are no consent checkboxes, music popups, progress bars, guest volume controls or visible track credits. A deliberate guest pause is retained per template/draft for the current application session, including replacement iframes and Back/Forward navigation; only a direct music toggle resumes it. This runtime preference does not rewrite saved invitation music settings.

Standalone Demo and published invitation music is prepared but remains paused behind the opening screen. The opening click requests audible playback synchronously when its selected source is available; animation completion and scroll-controller cleanup do not suspend or restart it. Preview, template-detail and new-editor navigation clicks prime the same player that the renderer adopts. Only music metadata is warmed on the catalogue, never every card's audio. Delayed metadata, uploaded-file reads or native autoplay restrictions can still require another trusted interaction. No synthetic clicks or timer-based playback retries are used.

The persistent app shell publishes committed route changes to `MusicPlayback`. `shared-playback.ts` leases one native element per template preview, invitation/draft or published slug across same-origin parent and iframe views. Preparation coalesces pending reads and never reloads an unchanged selected source. Unrelated editor changes, device-mode changes and draft saves preserve playback. Final lease release clears media and listeners; synchronous Strict Mode reacquisition preserves the element. Audio auditioning temporarily takes ownership and yields back without resetting the background track. Eligibility uses the **top-level** Detail, Editor (including cloud/customer editors), Demo or published route plus the owning invitation, not just the iframe URL. Thumbnail renderers remain silent.

Playback intention is independent of actual playing/loading/blocked/buffering state. Top-page visibility, `pagehide`, `pageshow`, freeze/resume and foreground events suspend/resume at the previous position, including returning from Google Maps; visible blur alone does not pause music. Foreground events may attempt recovery, but manual pause and configured mute are never overridden. Native autoplay failures retain an eligible trusted-interaction fallback, removed after success or manual pause. Current-request guards prevent stale `play()` promises from restarting a paused, disposed or inactive player. Same-origin preview iframes retain `allow="autoplay"`; no application Permissions-Policy disables it.

`tests/music-lifecycle.test.mjs` covers lifecycle, ownership, idempotent preparation, stale requests and Strict Mode leases. `tests/shared-music-playback.spec.ts` observes real native playback in all 11 wedding templates, mobile editor Maps/name/tab changes, preview/detail sharing, auditioning, device modes, looping, manual pause and native Chromium autoplay rejection. The account fixture in `tests/cloud-invitation.spec.ts` covers explicit save, cloud reopening and published rendering without invoking payment or publication. WebKit/mobile viewport automation is not physical iPhone or Facebook/Zalo in-app-browser verification. Birthday and reunion templates have no registered public music-enabled renderer yet.

Playback requests use the configured audible volume when calling `audio.play()`; they do not exploit a muted/zero-volume request and subsequently unmute to circumvent policy. Fading begins only after the browser accepts playback. Rejected promises are handled, not repeatedly retried without interaction. Same-origin preview/editor iframes use `allow="autoplay"`; asynchronous `postMessage` is never treated as transferable user activation. Browsers and mobile power/data policies can still require a direct tap inside the frame.

The vinyl follows native playing/pause/end state and stops rotating under reduced motion. Volume and looping remain configurable only in the editor (set volume to zero to mute). Scrolling, album/gift dialogs, guestbook submissions and reactions do not interrupt music. Our Film and The Vow retain their intentionally disabled default heart reactions. Hidden tabs and inactive routes temporarily suspend music; preview close, source replacement and renderer disposal release obsolete resources.

### Animation documents and music

`WeddingData.presentation` optionally carries a versioned `WeddingDocument` (also exported as `WeddingPresentation`). Missing settings in older wedding records use the selected template's profile; older cover layers with no `animation` remain unchanged. The presentation schema defaults missing music to disabled/manual. Invalid stored settings show a recovery message rather than silently pretending to save.

`AnimatedElement`, `AnimatedSection`, the profile context and Motion viewport detection run in the current document, including iframe previews. Presets cover fade/slide/zoom, blur, clipping, rotation, parallax, Ken Burns, stagger, typewriter/handwriting reveals, floating/bounce, page flip, SVG drawing and flower bloom. Duration, delay, easing, direction, trigger, repeat, threshold, intensity and enabled state are validated. Continuous work pauses offscreen or while the document is hidden; reduced motion uses readable static content. An accessible global pause control and separate wish pause control are available.

Template demos and editor previews render the invitation directly; saved opening-style settings remain available for other invitation contexts. Reactions are throttled, capped at 24 active particles and removed by completion or timeout; they never create analytics. Floating and inline wishes use one `WeddingGuestbookProvider` with the existing entry schema, a 100-entry session cap and five-second shared cooldown. Names are limited to 60 characters and messages to 500; tags/control characters and honeypot submissions are rejected, and React renders plain text. These client-side limits are **not production abuse prevention or moderation**.

### Live Wedding Wishes

The shared invitation renderer provides a viewport-anchored feed, send-wish bottom sheet, show/hide control and optional floating hearts. Detail phone previews, Demo and the continuous Editor canvas use the same component. Five sample messages rotate every 3.5 seconds; up to four bubbles are shown by default for eight seconds, with a 350ms entrance and 500ms exit. Reduced motion removes positional animation and heart particles. Test submissions appear immediately in both the feed and full guestbook, close the sheet without changing the invitation scroll position, and never write production or persistent guestbook records.

The editor canvas hides live wishes and their controls; Effects → **Lời chúc** offers an eight-second sample-only preview. Changing tools or entering RSVP stops that preview. The settings independently control the guestbook, floating feed, submissions and animation speed; older settings retain their previous defaults. Floating wishes temporarily disappear while RSVP or the inline Guestbook is visible, without changing the guest's hide/show preference. The inline guestbook also respects the guestbook and submission switches.

Template Detail mounts no parent playback toolbar, fullscreen control or invitation “Dừng hiệu ứng” button. Its single existing `WeddingMusicPlayer` toggle sits 12px inside the phone viewport's top-right; wishes occupy the bottom with safe-area spacing. Removing the parent toolbar, rather than hiding it, prevents it from intercepting iframe wish clicks. Cinematic scrolling temporarily suspends for the native wish dialog and resumes only if it was previously intended to run; typing, heart reactions and music toggling do not convert this temporary suspension into a manual pause. A prior manual pause remains paused after closing the form. Editor and standalone Demo navigation controls are unchanged. `tests/detail-cinematic.spec.ts` verifies actual pointer hit testing, input focus, Vietnamese composition events, submission, automatic-scroll recovery, music ownership, looping and reduced motion.

“Lời chúc trực tiếp” in the Editor saves enabled/hearts, template-derived colors, opacity, visible-count, duration and animation speed through the existing presentation autosave document. Older drafts keep their existing effects preferences and inherit their template palette. The iframe uses the existing continuous-preview viewport coordinates; no extra document spacing or body scroll locking is introduced. Music, Demo playback controls and Editor toolbars retain their own space.

Activity is gated by the top-level route, invitation/draft identity, visible frame ancestry, tab visibility and active dialogs. Retained inactive frames unmount the feed and stop its timers/reactions; returning to an eligible invitation resumes samples. Thumbnail hover renderers do not mount the overlay. The route bridge reuses the existing music eligibility checks without changing playback preferences or creating another audio service.

Run `npm run test:preview -- tests/live-wishes.spec.ts` for all-nine-template Detail/Demo coverage, temporary submission/history and spam-validation checks, animation/heart bounds, settings persistence, workspace positioning, publishing-dialog isolation and repeated retained-route/tab navigation.

### Published Guestbook compatibility audit

Published wishes use `/api/publication-guestbook` and the existing publication-scoped database entries, not the temporary preview store. Basic publications cannot read or submit wishes or render RSVP. Premium and Luxury publications may display enabled Guestbook/RSVP; bilingual invitations remain Luxury-only. The empty Guestbook still renders its form. Static Guestbook access does not require floating wishes to be enabled; read-only Guestbooks retain their history without a submission form. Public history reads return the latest 100 messages, without imposing the demo's 100-submission cap.

After the invitation opens, enabled live wishes automatically cycle through real messages and prioritize newly received messages. The player pauses in hidden tabs and avoids forms and dialogs; an empty history has no floating overlay. While live wishes are enabled, the existing publication-validated API is polled every 15 seconds in visible tabs and refreshed on return. Anonymous Realtime table access is not enabled: its existing RLS policy is owner-only. The regular Guestbook still loads once when live wishes are disabled. Editor effects play only on explicit preview, and demo invitations may use sample messages. No database migration is needed for automatic playback.

The audit found shared suppression, not missing template integrations: the public renderer discarded `guestbook` from the section list, legacy publications were excluded from persistence, new publications were excluded from floating wishes, and database RPCs required nonlegacy publication and explicit floating-wish flags. Snapshot allowlists also discarded legacy Guestbook settings. The corrected renderer applies authoritative paid-plan gates after draft projection and passes exact publication identity to the shared provider. The database compatibility functions delegate entitlement resolution to `get_published_invitation`; they do not trust client plan claims or source-invitation upgrades.

| Template | Quick Preview / Detail / Demo / Editor, before → after | Eligible published Guestbook, before → after | Published Basic, after | Premium / Luxury RSVP, after |
|---|---|---|---|---|
| Hỷ Sự (`hy-su`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| The Eternity (`the-eternity`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| Dear Love (`dear-love`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| Love Letter (`love-letter`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| Our Film (`our-film`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| Just Married (`just-married`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| The Vow (`the-vow`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| Secret Garden (`secret-garden`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| Amour (`amour`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |
| The Moonlit Garden (`moonlit-garden`) | Present → present | Suppressed → enabled when configured | Guestbook/RSVP unavailable | Enabled when configured |

Editor forms remain demonstration-only, with submission disabled. Showcase/Demo submissions remain temporary. Template designs and audio controllers are unchanged. Shared gift QR rendering is now also gated by the existing Premium entitlement; Basic music, galleries, schedules and maps retain their existing rules. Effects retain saved settings and existing publication entitlement validation.

**Migration and safety:** after approval, apply only `20261225120000_publication_guestbook_compatibility.sql`, after the existing publication guest-isolation and RSVP migrations and before releasing these application changes. It replaces two functions with unchanged signatures and service-role-only grants. It does not alter tables, RLS, snapshots, payment records, entitlements, URLs or existing messages. No republication or payment is required for eligible missing-field snapshots. Existing explicit `false` settings and hidden draft sections remain authoritative. Old snapshots where prior projection wrote `false` cannot safely be distinguished from a user's disabled Guestbook: do not automatically backfill or re-enable those records.

Before applying to production, use an authorized read-only connection to inventory eligible publications; this query has **not** been executed against production:

```sql
with eligible as (
  select p.*, public.get_published_invitation(p.slug) as resolved
  from public.invitation_publications p
  where p.status = 'published'
    and (p.expires_at is null or p.expires_at > now())
)
select legacy, resolved->>'plan' as plan, count(*) as publications,
  count(*) filter (where published_snapshot#>'{theme_configuration,liveWishes,guestbookEnabled}' is null) as missing_live_flag,
  count(*) filter (where published_snapshot#>'{content,wedding,guestbook,enabled}' is null) as missing_guestbook_flag,
  count(*) filter (where published_snapshot#>'{content,wedding,guestbook,enabled}' = 'false'::jsonb
    or published_snapshot#>'{content,wedding,sections,guestbook}' = 'false'::jsonb
    or published_snapshot#>'{theme_configuration,liveWishes,guestbookEnabled}' = 'false'::jsonb) as explicitly_disabled
from eligible
where resolved->>'publication_id' = id::text
  and resolved->>'plan' in ('premium', 'luxury')
group by legacy, resolved->>'plan';
```

Capture the previous function definitions for rollback and compare snapshots, payment/entitlement records, URLs and message counts before/after the function-only migration. Verify exact-publication read/write, paid legacy access, explicit disable, Basic/expired/unpaid rejection and grants in staging. Local PostgreSQL regression checks verify unchanged protected records during migration. No historical-data backfill is required or included; affected production record counts remain unknown.

`tests/guestbook-template-consistency.spec.ts` uses local publication fixtures for all ten templates at 390px/1440px across Basic/Premium/Luxury, empty/populated and disabled/read-only histories, legacy/missing settings, Vietnamese/English, anonymous application-API submissions and reload retrieval. It also checks showcase integrations, floating-control input hit-testing, late-fetch races and publication navigation isolation. Build and run with dummy local Supabase credentials pointing to `http://127.0.0.1:3197`; the suite manages its own mock backend. The mock is not evidence of database authorization: `tests/publication-guest-isolation-postgres.test.mjs` separately installs real migrations in an ephemeral local PostgreSQL cluster and verifies persistence, paid resolution, grants, isolation and upgrades. Production has not been inspected or mutated.

The initial focused audit passed Chromium 110/110, WebKit Guestbook 82/82 and publication RSVP presentation 6/6. The subsequent release validation expanded coverage and exposed older regression-test issues; final results are recorded below rather than treating the initial focused run as full release sign-off.

The initial older live-wishes/RSVP/visibility/gift browser batch passed 16/23. All seven failures were independently reproduced against both the current tree and an isolated archive of pre-Guestbook commit `1c0066a`, without replacing current files. Stabilization corrections:

- Standalone RSVP and Quick/Detail tests now exercise the approved name/count/select controls. Ceremony checkboxes remain opt-in; the tests verify their absence when not enabled instead of expecting an obsolete stepper.
- The editor suppression test uses The Eternity, whose fresh preview enables RSVP. Fresh Basic templates intentionally start with RSVP disabled. Current `Lời chúc trực tiếp` tools replace obsolete tab labels.
- Editor form visibility now reads `--editor-visible-top` and `--editor-viewport-height` from the actual continuous invitation root, not `<html>`. The full-height iframe is not the visible workspace viewport. This preserves sample positioning and prevents offscreen lower forms from incorrectly suppressing effects.
- The editor settings test verifies native modal suppression/restoration and the approved unauthenticated publishing redirect to login, rather than expecting an unauthenticated checkout dialog. It also establishes a non-form workspace position after reload: WebKit restored the viewport to 7961px, legitimately making the Guestbook visible and suppressing floating samples.
- Retained-frame tests maintain an aggregate timer ledger in the active host. Evaluating script inside a browser-frozen iframe never completed; the trace showed a pending frame evaluation, not a leaked timer. The ledger still verifies zero timers across all retained documents, handles document disposal/pageshow, and checks visible overlays through host DOM. Returning to an already-open retained Demo does not require clicking a nonexistent opening control. Opening readiness handles both the standalone opening overlay and the visible invitation main; the opening overlay is not necessarily inside `.invitation-theme`. History assertions wait for the intended URL.
- Narrow embedded forms reserve a stable right-hand gutter for the existing music toggle. This fixes a genuine Quick Preview input overlap uncovered after correcting obsolete RSVP assertions, without changing audio ownership or template sections.
- The 120-second native Demo audio test no longer discards valid progress when native `timeupdate` events are coalesced more than two seconds apart. Its original duration, greater-than-110-second progress threshold, zero-pause, unchanged-play-call and continuously-active-icon assertions remain intact. The shared playback controller was not changed.

The untouched lint baseline was 30 errors/seven warnings. Two related test-harness variable names and the two unused shared-renderer values were corrected. Final repository-wide lint is 28 errors/five warnings, with zero new findings after normalizing checkout paths in both filenames and diagnostic messages. The remaining 13 source errors, 15 test-harness errors and five warnings are unrelated existing technical debt: admin screens/API, atelier gallery/initial-state tooling, other payment/account/admin test harnesses, preview tools and a temporary Playwright configuration. All directly related files pass focused lint. Do not rewrite unrelated modules as part of this release.

Final local validation:

| Check | Actual result |
| --- | --- |
| Expanded Chromium release browser batch | 138/139 passed before the retained-opening test correction |
| Expanded WebKit release browser batch | 136/139 passed before the restored-viewport, opening-selector and audio-accounting test corrections |
| Final seven stabilization cases plus 120-second native audio | Chromium 8/8 and WebKit 8/8 passed; no skips or relaxed assertions |
| Broad feature/API/RSVP/payment/entitlement/music/database units | 258 passed, zero failed, two existing full-Supabase integration skips |
| Final migration, record/metadata invariance and read-only SQL scripts | 13/13 passed |
| Real local PostgREST/PostgreSQL/application integration | 7/7 passed; browser persistence/reload subtest passed in both Chromium and WebKit |
| Focused lint and whitespace checks | Passed |
| Normal-environment TypeScript and production build | Passed |

The full 139-case engine batches were not rerun after the final test-only corrections; the final targeted runs cover every failed case and all seven original stabilization cases. The two skipped tests require disposable full Supabase databases configured through `CARDORA_PAYMENT_TEST_DATABASE_URL` and `CARDORA_ENTITLEMENT_TEST_DATABASE_URL`; they are not counted as passing. On macOS, the broad local PostgreSQL harnesses ran with `TMPDIR=/tmp` to avoid the Unix socket path-length limit.

The real backend integration verifies anonymous submission, actual persistence and reload retrieval, legacy Premium/Luxury, missing and static settings, disabled/read-only/Basic/expired denial, sibling-publication isolation, floating visibility, RSVP persistence, execution grants and rate limiting. It uses generated local JWTs and disposable containers, with cleanup also verified after deliberate startup failure. It does not prove compatibility with a complete production Supabase schema or substitute for staging:

```sh
CARDORA_GUESTBOOK_BROWSER=1 CARDORA_GUESTBOOK_ENGINES=both \
  node --experimental-strip-types --test tests/local-guestbook-postgrest.integration.mjs
```

### Safe Guestbook production release

**Production status remains NOT READY until authorized production preflight results and staging checks are reviewed.** No production database was accessed, migrated or used for test records.

1. Manually run [`supabase/verification/guestbook-preflight.sql`](supabase/verification/guestbook-preflight.sql) in the Supabase SQL Editor. It runs in a read-only transaction and rolls back; it returns only schema/function/security metadata, aggregate configuration counts and protected-record fingerprints. Export all result sets. Save `function_definition`, `owner`, `execution_acl`, RLS policies and generated `rollback_sql` securely outside the repository. The generated rollback SQL is returned as text, not executed. Fingerprinting large tables may require an off-peak window or a read-only database snapshot; legitimate concurrent writes can change fingerprints.
2. Share the PASS/FAIL/WARN results for review, omitting private row data. Exact body fingerprints and security PASS mean the compatibility functions are already effectively installed even if migration history is absent. Different bodies are WARN, not proof they need replacement: inspect definitions and any extra overloads. Missing dependencies, unsafe permissions/search paths, or RLS failures block release. Do not blindly rerun earlier migrations.
3. Restore a disposable staging copy and validate its deployed application against the compatible functions. Local end-to-end integration is available through `tests/local-guestbook-postgrest.integration.mjs`: real Supabase JS, PostgREST, disposable PostgreSQL and an isolated Next application, without production secrets or records. Its minimal schema fixture is not a full production Supabase clone.
4. If required and approved, execute **only** the complete contents of `supabase/migrations/20261225120000_publication_guestbook_compatibility.sql`, wrapped in `BEGIN;` and `COMMIT;`, as a role authorized to replace the existing functions and set their grants. Keep the currently deployed application serving during the function-only migration. Required publication-isolation and latest RSVP-resolution functions must already exist. This change adds compatible paid legacy/missing-field support and does not change function signatures or mutate protected rows.
5. Run [`supabase/verification/guestbook-postflight.sql`](supabase/verification/guestbook-postflight.sql) manually before application deployment. It is read-only, verifies exact function bodies/security, RLS, RSVP signatures and aggregate publication authorization, and emits no message content. Compare owners, ACLs, RLS policies and protected-table fingerprints with preflight. Investigate mismatches; do not treat fingerprint differences during concurrent customer writes as proof the migration changed rows. Re-run preflight to compare full policy/definition metadata.
6. Deploy the reviewed application only after database checks pass. Verify representative eligible legacy/new publications, disabled/static/missing settings, Basic/expired denial, anonymous persistence/reload, exact-publication isolation, mobile forms and existing audio in staging. Production smoke checks should be read-only unless specifically approved; do not insert synthetic customer wishes. Never backfill explicit false settings automatically.

**Rollback:** retain the previous application release and exported original SQL before step 4. If the application fails, roll back the application first; the expanded database compatibility is compatible with the previous application's more restrictive renderer, so database rollback is not automatically necessary. If database rollback is explicitly approved, execute both captured original function definitions, ownership and grant-restoration statements in one transaction, then verify original definitions/ACLs and RLS. Do not drop functions, delete messages, replace snapshots or edit payment/entitlement records. If preflight showed functions were absent, stop: this restoration strategy requires existing definitions and must be reviewed rather than improvised. A database rollback can deny newly supported legacy/static Guestbook access, so do not retain the new application with old functions.

The editor offers per-cover-layer animation controls without changing Moveable's positioning surface, per-section settings, global effects and an actual wedding renderer iframe. Section/effect/music edits auto-save under `hy:presentation:<slug-or-draft-id>:v1`; layer settings save with the existing artwork document and participate in undo/redo. The live iframe receives browser storage events, not unvalidated parent-document scroll coordinates. “Chạy thử hiệu ứng” and “Mở lại thiệp từ đầu” recreate the preview, stopping old resources. Embedded marketplace previews always use isolated template defaults, never customer-uploaded audio or customer presentation settings.

The twelve music categories and complete track metadata contract are in `config/music-library.ts`, including jazz, soft piano, romantic instrumental and violin categories. Public curated tracks need verified redistribution permission; the supplied MP3s still require that review as explained above. Local MP3/WAV/OGG/M4A uploads require an editor-only rights checkbox, matching extension/MIME, at most 15 MB, browser codec support and successful decoding. Uploads and metadata are stored in the `hy-wedding-audio` IndexedDB database, **not localStorage**; settings contain only track IDs. The editor supports replacement/removal, search/filter, audition, manual/automatic start, volume and looping. Legacy `opening-consent`, `showTitle` and `appearance` values still parse without losing saved documents; no guest consent/title/settings UI is rendered. Audio uses immediate native playback and single-owner coordination across same-origin frames; hidden pages suspend playback, while final lease release or source replacement clears playback and object URLs. Missing/unavailable selected assets expose an actionable status.

### Shared calendar, venues and gallery

`WeddingDocument` extends the existing version-1 presentation envelope without renaming its storage key or losing older drafts. It owns optional `weddingDate`, `weddingEvents`, `galleryImages`, `gallerySettings`, `calendarSettings`, `venueSettings`, `galleryLimit`, `sectionOrder` and `giftSettings`. Existing `sections`/`elements`/`effects` remain animation settings, `music` remains the single playback configuration, and `WeddingData.sections` remains the existing section-visibility source. These fields are reused instead of adding independently editable `musicSettings`, `animationSettings` or `sectionVisibility` duplicates.

`resolveWeddingDocument` migrates missing fields from legacy `WeddingData`, adds stable photo IDs and safe defaults, and applies the selected template's module profile. Editor writes materialize this resolved content into the same validated draft repository. `projectWeddingData` supplies compatible views to existing hero, cover, RSVP and animation components; templates never maintain their own event/photo copies. Hero/cover/closing labels use the document's timezone, while each ceremony renders its own timezone. UUID draft template switching keeps compatible content, local asset IDs, music and explicit settings and does not touch another draft. It preserves configured layouts/effects rather than overwriting them with the new design's defaults.

Calendars are Monday-first with Vietnamese labels, dynamic month/year and multiple event dates, an animated date heart, independently switchable countdown/lunar date, and an event timeline. Vietnamese lunar conversion uses the pinned `@dqcai/vn-lunar` package (declared MIT); regression fixtures cover Tết 2024/2025/2026, the 2023 leap second month and Vietnam's 2007 New Year difference from China. UI date editing supports 1900–2199. `Asia/Ho_Chi_Minh` is the default, not a fixed UTC offset for every event. IANA wall-clock conversion rejects nonexistent and ambiguous DST times with an explicit message. ICS files use UTC DTSTART/DTEND, the event's timezone metadata, stable wedding/event UIDs, escaped text, CRLF and UTF-8 byte-safe folding. Google Calendar links carry the same instants and timezone. Apple/Outlook format compatibility is covered structurally; native calendar applications were not manually exercised.

Each event supports engagement/bride/groom/reception/custom types, family, date/time, IANA timezone, duration, venue, address, coordinate pairs, optional Google Maps link/embed, local venue photo, description and independent visibility. Directions prefer the validated resolved sharing destination, then the original sharing link, then Google's free `/maps/dir/?api=1` URL with coordinates or the full address. Embeds accept only HTTPS `www.google.com` or `maps.google.com`: `/maps/embed` with a nonempty `pb`, or a validated keyless `/maps` URL with `q`/`cid` and `output=embed`. Credentials, custom ports, fragments, other origins and embedded API keys are rejected. There is no API-key integration or arbitrary iframe input. Frames load near the current iframe's viewport, expose loading/timeout/retry states and always retain directions/address fallback. A map interaction button prevents scroll capture until explicitly activated and pauses demo scrolling through the existing interaction handler. Cross-origin Google responses cannot be inspected to prove that a map is usable after its load event; directions remain available if Google is blocked.

**Cập nhật bản đồ** extracts one HTTPS Google Maps URL from desktop/iOS clipboard text (including names, newlines and invisible formatting characters), retaining sharing parameters such as `g_st` and `g_ep`. The shared server resolver supports `maps.app.goo.gl`, `goo.gl/maps`, Google Maps place/search/coordinate/directions URLs and an explicit localized-domain allowlist in `google-maps.ts`. Short links use manual, host-and-path-validated redirects with a six-second timeout and at most three redirects; arbitrary Google redirect endpoints are not allowed. Destination coordinates, place IDs and CIDs take precedence over camera coordinates; unsupported destinations fail rather than using a default location. Updating one ceremony preserves other ceremonies and the previous valid map on failure, immediately synchronizes the existing preview without navigation, and only updates device-local presentation state, not a cloud draft. Existing draft-save/publication actions persist the original and resolved URLs and embed; no migration or paid Maps API is required. Venue/address text remains user-authored because this integration does not geocode addresses.

Application-language synchronization only accesses same-origin, non-opaque invitation preview frames. External Google Maps frames are excluded before reading `contentDocument`, avoiding WebKit cross-origin exceptions while retaining language updates in the editor preview.

The shared gallery supports grid, masonry, carousel, polaroid, filmstrip, scrapbook, editorial and fullscreen slideshow presentations. Individual image metadata includes caption, alternative text, cover/contain cropping, focal X/Y and aspect ratio; settings add desktop columns, global aspect ratio, animation and manual slideshow interval. The lightbox supports focus restoration, Escape/arrows, previous/next, mobile swipe, zoom/pan and opt-in slideshow, which stops while hidden and is unavailable under reduced motion. Reordering works by pointer or keyboard drag, with Vietnamese announcements and up/down alternatives. Slideshow never starts automatically.

JPEG/PNG/WebP/HEIC/HEIF uploads require matching extension/MIME when supplied, verified binary content and successful decoding. The source limit is **50 MiB** (52,428,800 bytes, displayed as “50 MB”) for every plan; the former restriction was **8 MiB**, not 8 KB, plus an independent 40-megapixel decode cap. Sources are now bounded by 120 megapixels and 30,000 pixels per edge. SVG, animated images and arbitrary external image URLs are not accepted.

`image-upload-policy`, `image-file-inspection`, and the worker-backed `image-optimization` pipeline preserve aspect ratio, orient images, remove EXIF/GPS/XMP metadata and resize only when needed, to a longest edge of 2560 pixels. Preferred output is WebP at quality 0.88, preserving transparency; browsers without WebP encoding use JPEG at the same quality for opaque photos, or PNG when pixels contain transparency. The 1.5 MiB output target is soft: complex images may be larger rather than aggressively lowering quality. Already-small, correctly oriented images are sanitized without recompression. HEIC/HEIF native decoding falls back to the lazy-loaded `heic-to` converter (LGPL-3.0); include its dependency notices in distributed applications. Browsers need same-origin module workers and Blob workers for this conversion. A worker-unavailable native-canvas fallback is bounded to 40 megapixels and may require exporting HEIC to JPEG first.

All upload entry points share sequential processing and per-file Vietnamese status, cancel/retry controls, and independent successful commits. Decoders, canvases, workers and object URLs are released on completion/cancellation; the queue retains failed/cancelled source Files only while retry is available. “Đã tải ảnh thành công” means the optimized Blob **and, for image slots, its draft reference** were saved locally. Completed rows show only the file name and success status, without technical helper text. Account/publishing synchronization is a separate stage, clearly labelled. Browsers upload through owner-authorized, path-bound Supabase signed upload URLs using binary multipart requests and real XHR byte progress (capped at 99% until Storage confirms success); publication also shows completed/total asset counts.

The `hy-wedding-images` IndexedDB database stores optimized binary ArrayBuffers and size/dimension/timing metadata; legacy Blob and ArrayBuffer records remain readable. The bounded optimized-byte copy avoids Safari's IndexedDB incompatibility with worker-created Blobs without duplicating the original high-resolution source. Invitation JSON/localStorage stores only `local-image:<uuid>` references, never Base64 or data URLs. Publication/republishing uses authenticated direct binary Storage uploads, stable owner/invitation/asset UUID paths, no overwrite, and exact-byte verification before reusing an existing object. Failed uploads remain retryable under the same path instead of producing duplicate objects. Existing ownership, private-bucket policies, protected payment snapshots and paid republishing entitlement checks are unchanged; no payment is introduced for replacement images.

Public image requests still require exact `is_published_invitation_asset` authorization, then redirect to a five-minute signed Storage download URL instead of proxying image bytes through a Vercel Function's 4.5 MB response limit. Audio delivery and byte-range handling are unchanged. Revocation prevents new signed URLs immediately; URLs already issued expire within five minutes. The service-role key remains server-only. No large-request beta, public bucket, hosting-limit increase or additional payment is required.

Local headless browser measurements (processing time excludes file selection, IndexedDB and network) use repository-owned photos and generated fixtures:

| Fixture | Input | Stored output | Dimensions | Chromium processing |
| --- | --- | --- | --- | --- |
| Existing wedding portrait JPEG | 373,431 bytes | 373,431 bytes, unchanged JPEG | 1000 × 1500 unchanged | 12 ms |
| HEIC derived from that portrait | 294,088 bytes | 299,104 bytes, WebP | 1000 × 1500 unchanged | 655 ms |
| High-entropy procedural PNG | 41,098,540 bytes | 3,212,992 bytes, WebP | 4000 × 3000 → 2560 × 1920 | 724 ms |
| JPEG byte-boundary fixtures | 5/10/20/30/50 MiB | 129,410 bytes, WebP each | 1200 × 801 unchanged | 69–163 ms |

The boundary fixtures deliberately pad a real repository JPEG; they verify byte limits, **not** authentic 50 MiB camera compression. The 12 MP fixture is procedural noise, not a professional photograph, and intentionally exceeds the soft output target. The largest measured UI timer interval during that batch was 25 ms in Chromium and 135 ms in WebKit. WebKit's JPEG encoding fallback produced 256,061 bytes for boundary photos, 546,280 bytes for HEIC, and 4,630,195 bytes for the high-entropy fixture. These timings are not physical-device memory benchmarks.

Deleting/replacing a successful image removes its document reference but retains the old asset because other drafts, snapshots or paid preparations may reference it. Newly persisted assets whose draft commit fails are removed. Cross-draft/cloud orphan garbage collection is not implemented: deleting files without knowing all references could break published invitations. Clear this origin's site data to reclaim retained local media, understanding that this also removes local drafts. Real iOS/Android/in-app-browser device memory testing is still necessary; worker serialization is not a guarantee that every 120 MP HEIC can decode on a low-memory phone.

The local plan selector applies the catalog's 20/50/100-photo bounds to upload batches and document validation. It does not charge a customer or prove a paid entitlement. A production backend must enforce trusted entitlements, tenant ownership, MIME/content validation and storage quotas independently. Manual account saves do not synchronize media or publish invitations.

Uploaded audio works only in the same browser/origin and can disappear when storage is cleared or evicted. It is not a published URL, backup, license verification service or cloud asset. Browser codec support varies. IndexedDB, decode, quota and playback errors are reported explicitly. The single in-frame vinyl uses the template's registered default or the editor's saved selection.

Native preview/gallery dialogs support Escape, focus containment and focus restoration; gallery navigation also supports arrow keys. Forms have associated labels, keyboard focus states, length/guest limits and status messages. Countdown calculations use the stored instant and avoid hydration mismatch. Imported dates outside the calendar's supported range show an explicit recovery message without deleting their data or blocking the invitation. Reduced motion disables entrance animation, transitions and smooth scrolling.

### Visual cover editor and guest demonstrations

The full editor offers text layers, three bundled photo choices, paper/text colors, fonts, dragging, resizing, rotation, visibility and stacking order. Layer handles support keyboard sorting; canvas arrow keys move a layer one pixel, or ten pixels with Shift. Numeric controls provide alternatives to pointer gestures. Zustand/Immer keeps immutable snapshots with up to 30 undo steps; a new edit clears redo. Covers use a versioned, validated 360 × 580 document with at most 20 unique layers. Couple names, date and headline bind to the same `WeddingData` used by all templates.

- Covers: `hy:artwork:<template-slug>:v1`. Save explicitly, then open the wedding demo. The saved cover replaces only the hero; the template's other sections remain intact. The editor initially opens the sample; use “Mở bản đã lưu để chỉnh sửa” to resume. Removing the saved cover restores the original hero.
- Guest demonstration: `hy:guest-invitation-demo:v1`. Add up to ten demo names and manually mark invitations as sent. No messages are actually sent.
- Personalized links: `/demo/<template>?guest=<encoded-name>`. The name is visible in the URL and must be 1–60 characters. Do not put confidential information into it. Links do not transmit local drafts or artwork to another device.
- RSVP management: switch between clearly labeled fictional examples and real responses submitted locally for the selected demo template. Filter responses and export a UTF-8 CSV. CSV fields are escaped and formula-like prefixes neutralized.

The compact homepage editor keeps changes only for its current mounted session. “Tạo thiệp miễn phí” opens the local editor; it does not create an account, a hosted website or a free publishing entitlement.

### Live template previews

Homepage and marketplace cards keep static covers until 250ms of continuous fine-pointer hover. Only the active card mounts `/thumbnail/[template]`, which renders the existing template registry and animation providers with default content, no audio/player/control components, and inert interactions. The cover remains until hydration, fonts and cover images are ready. A single animation-frame loop scrolls the actual document height at constant speed and smoothly returns to the top; leave, filtering/unmount, hidden tabs, loss of focus, and changes to input/motion preferences cancel all work and discard the frame. The viewport dimensions and grid remain unchanged; the visual frame scales to 1.04 with a 300ms transition. Reduced-motion and touch devices retain static covers. Desktop thumbnail clicks go to Detail; touch thumbnail taps and explicit **Xem trước** buttons retain the shared modal.

Preview buttons on the homepage, marketplace and saved-template filter open one shared native `<dialog>` without navigating. The dialog supplies browser focus containment, Escape handling (including from the iframe), explicit focus restoration, backdrop dismissal and body scroll locking. Desktop uses a mobile invitation beside template information; mobile uses a near-full-screen layout, collapsed information and a safe-area-aware sticky action bar.

The iframe loads `/demo/<slug>?embed=true&previewSession=<uuid>` and uses the same registry renderer, fictional data and complete wedding sections as the standalone demo. Embed mode intentionally ignores saved customer information, saved artwork, `guest` and `draft` query parameters. The storefront/demo toolbar and brand footer are omitted, not the wedding content. Loading requires a valid child handshake, not merely an iframe `load` event; a 15-second timeout provides retry and standalone-demo recovery. Switching templates remounts the iframe with a fresh session; closing removes it entirely.

Previews open directly on the hero. Quick previews and editor preview pop-ups provide time-based automatic scrolling, pause and restart; quick previews also link to the full demo. Music uses only the vinyl inside the invitation. Touch, pointer, wheel and keyboard interactions pause automatic scrolling, not music. Reduced-motion mode disables automatic scrolling by default and decorative motion. Scroll reveals use iframe-local Motion/IntersectionObserver; reactions are ephemeral demo interactions, not analytics. Restart returns to the hero and replays animations without resetting music or draft data. The editing canvas never auto-scrolls. Hidden documents suspend playback; unmount removes listeners, observers, animation frames, timers and audio resources.

Parent and child exchange strict `hy-preview/v1` messages only after checking **exact origin, sender window, registered slug and session UUID**. Commands are `ping`, `play`, `pause`, `restart`, `music` and `stop`; child replies contain playback state or an Escape close request. This protocol is for same-origin UI coordination, not authorization.

- Favorites: `hy:favorite-templates:v1`, shared across collections and refreshed through the existing storage adapter. No backend counts are fabricated.
- Embedded RSVP: `hy:preview:<slug>:v1:rsvp`; embedded guestbook submissions stay only in the current renderer session. These cannot modify legacy demo records or draft records. No preview submission makes a production API request.
- “Dùng mẫu này”: creates `hy:wedding-draft:<uuid>:v1` containing a deep copy of complete default `WeddingData`, template identity and creation time, then opens `/editor/<uuid>`. A synchronous guard prevents repeated clicks from creating duplicates. Existing drafts and the legacy per-template keys are never overwritten.
- Independent draft edits/covers: `hy:draft:<uuid>` and `hy:artwork:<uuid>:v1`. The editor's information controls and saved-cover preview retain that ID. A local draft demo uses `/demo/<slug>?draft=<uuid>`, separate `hy:demo:<slug>:draft:<uuid>:rsvp` responses and its own temporary guestbook session.

Draft links work only in the browser/origin where they were created; missing or invalid records show a recovery screen. Keep the editor URL to return to a draft. Authentication, cloud synchronization and public publishing remain future integrations.

### Full-screen editor workspace

The `/editor/<template-or-draft-id>` workspace keeps the existing local draft, cover and presentation keys. Its central iframe renders the complete local invitation; the tool panel reuses the existing cover, information, animation, album, event, gift and music controls. Cover changes autosave after a short delay, and the quick-image strip replaces album images through the validated IndexedDB image repository while retaining crop settings. Information and event forms still require their own save buttons. The project name is stored separately as `hy:project-name:<id>:v1`.

The canvas is a preview of the complete invitation, not a freeform editor for every section. Dragging, resizing and rotating currently apply only to cover text layers. The package dialog is informational and checkout is disabled: the package definitions in `src/config/publishing-packages.ts` do not confer entitlements. Real checkout and publication require authenticated server-owned drafts, authoritative package pricing and limits, verified payments and idempotent publishing; no payment provider or mock checkout is configured.

The modal's real QR code points to `/demo/<slug>` without embed/session/customer-draft parameters. By default it uses the current browser origin. Set the **public, non-secret** `NEXT_PUBLIC_SITE_URL` before building to use a reachable HTTPS deployment or development tunnel origin:

```bash
NEXT_PUBLIC_SITE_URL=https://your-reachable-site.example npm run build
```

Only HTTP(S) origins without embedded credentials are accepted. Localhost/loopback QR URLs show a warning because another device cannot reach the local machine through its own loopback address. The copy-link action reports clipboard errors and leaves a selectable link available.

## Future integration points

These are deliberately **not implemented** in Phase 1:

- **Persistence and authentication:** replace the local storage adapter with authenticated server actions/API handlers; authorize every wedding read/write and keep a schema-versioned `WeddingData` record.
- **Publishing:** introduce draft/published states, tenant-safe slugs, validated host routing, domain verification, cache invalidation and sharing metadata. Demo URLs are not customer publishing URLs.
- **Guest management:** public RSVP responses are server validated and rate limited; review retention and deletion policies before launch.
- **Payments:** enforce plan entitlements on the server and verify payment webhooks. Never trust a browser-selected price or grant publishing from a client callback.
- **Uploads:** use signed uploads, MIME/size validation, image processing and ownership checks. Enforce package limits once packages are actually sold.
- **Gifts and music:** verify owner-provided QR content/payment details and audio redistribution rights server-side, persist authorized assets to tenant-scoped storage, retain native autoplay restrictions and direct pause/play controls. Demo gift placeholders must never become payment codes.
- **Operations:** extend the Chromium preview regression suite to additional browsers and physical devices; add analytics with consent, monitoring and an error-reporting integration.

## Partner release readiness (Task 6A)

The active Partner workspace uses a centered, responsive business-dashboard
layout with burgundy financial emphasis, real metric cards, inline referral
copy feedback, and shared styling across invitations, customers, commissions,
withdrawals and settings. Overview quick actions reuse the authorized customer
workflow: **Create invitation** opens customer selection, while **Add customer**
opens the existing form at `/partner/customers?new=1`. This presentation update
does not change authorization, financial calculations, API routes or schemas.

The invitation dashboard validates PostgREST's one-to-one business link
(`partner_invitations` is an object or `null`) and normalizes it without losing
personal/business classification. An independently paid publication appears
alongside its editable source draft; each publication retains its own URL,
plan and expiration. Dashboard entry, window focus and publication-completion
events refresh the existing authenticated reads, not checkout creation.
Partner empty states link to the authorized customer workflow and do not show
the personal dashboard's local-only media warning. No migration is needed for
this listing/cache fix.

`tests/partner-invitations-local.spec.ts` reproduces the response-shape failure
against real local PostgREST and exercises the production app with controlled
payment/publication fixtures, customer filters, counters and authorization.
Set `CARDORA_PARTNER_LOCAL_SUPABASE_WORKDIR` to a disposable, fully migrated
local stack and run it against a production build configured for that same
stack. It never calls PayOS or uses a hosted database; test financial records
remain confined to the isolated stack.

The release recommendation is **NOT READY** pending staging/provider/device
verification and unresolved legacy browser acceptance failures. The full
[Task 6A report](docs/partner-release-readiness.md) documents confirmed fixes,
financial invariants, migration ordering, validation results, configuration,
manual checks, deployment and non-destructive rollback guidance.

Read-only operator checks are
[`partner_release_preflight.sql`](supabase/verification/partner_release_preflight.sql)
and
[`partner_release_postmigration.sql`](supabase/verification/partner_release_postmigration.sql).
The new forward migration
`20270101100000_partner_business_classification_guard.sql` preserves business
classification when invitation deletion is attempted. Include it after the
withdrawal migration in the reviewed release chain. No remote migrations,
deployment or real transfers are performed by Task 6A.

## Photography and licensing

Images are downloaded from Unsplash and reused under the [Unsplash License](https://unsplash.com/license). Photos depict stock subjects; all couple identities and event information in the application are fictional. The models/photographers do not endorse this product. Replace stock images with customer-owned, consented images before publishing customer sites.

| Local file | Original image source |
| --- | --- |
| `wedding-hero.jpg` | https://images.unsplash.com/photo-1519741497674-611481863552 |
| `couple.jpg` | https://images.unsplash.com/photo-1511285560929-80b456fea0bc |
| `ceremony.jpg` | https://images.unsplash.com/photo-1591604466107-ec97de577aff |
| `flowers.jpg` | https://images.unsplash.com/photo-1523438885200-e635ba2c371e |
| `celebration.jpg` | https://images.unsplash.com/photo-1519225421980-715cb0215aed |
| `table.jpg` | https://images.unsplash.com/photo-1511795409834-ef04bbd61622 |
| `moonlit-editorial/couple.webp` | https://images.unsplash.com/photo-1537633552985-df8429e8048b |
| `moonlit-editorial/horizon.webp` | https://images.unsplash.com/photo-1532712938310-34cb3982ef74 |
| `moonlit-editorial/silk.webp` | https://images.unsplash.com/photo-1529636798458-92182e662485 |
| `moonlit-editorial/moonlight.webp` | https://images.unsplash.com/photo-1519741497674-611481863552 |
| `moonlit-editorial/garden-candles.webp` | Nathan Cowley, https://www.pexels.com/photo/selective-focus-of-candlesticks-on-table-with-wedding-set-up-1128783/ |

The Moonlit Garden candlelight photograph is used under the
[Pexels License](https://www.pexels.com/license/), which permits website and
template use; it is downloaded locally, not hotlinked. The other Moonlit assets
use the Unsplash License above.

The Dear My Love's locally optimized studio photographs are by Jin Wedding and
used under the [Pexels License](https://www.pexels.com/license/). The bride and
groom portraits are crops of `embrace.webp`; the closing and envelope use the
invitation's own cover image. Stock subjects do not endorse Cardora.

| Local file in `public/images/dear-my-love/` | Original photograph |
| --- | --- |
| `embrace.webp`, `bride.webp`, `groom.webp` | https://www.pexels.com/photo/happy-asian-newlyweds-embracing-in-light-studio-5729046/ |
| `dance.webp` | https://www.pexels.com/photo/happy-asian-newlyweds-dancing-in-light-studio-5729044/ |
| `ribbon.webp` | https://www.pexels.com/photo/content-asian-newlyweds-holding-hands-in-wedding-studio-5729048/ |
| `joy.webp` | https://www.pexels.com/photo/happy-asian-newlyweds-standing-in-luxury-wedding-studio-5729051/ |
| `portrait.webp` | https://www.pexels.com/photo/positive-ethnic-newlywed-couple-in-luxury-outfits-at-wedding-celebration-5729126/ |

### Moonlit Garden: Korean Midnight Romance

The existing `moonlit-garden` ID and slug now render an independent nine-chapter
editorial design: a cinematic cover, offset portraits, oversized date typography,
photographic storytelling, a mixed-proportion album, dark reception details,
a personal RSVP letter, stationery-inspired gifts, and a photographic closing.
The five local WebP assets above are sample photographs, not a claim about the
subjects' nationality or endorsement. Existing customer photographs and text,
section ordering/visibility, theme customization, and image transformations take
precedence over sample defaults. Calendar, album gestures/lightbox, venues,
RSVP, guestbook, gift QR, entitlements, effects and music use existing infrastructure.

Cormorant Garamond and Great Vibes use the existing self-hosted invitation font
faces, including Vietnamese coverage. Bodoni Moda is self-hosted for numeric
date typography only, under the SIL Open Font License included at
`public/fonts/bodoni-moda/OFL.txt`; Be Vietnam Pro remains the body font.

**Compatibility:** publication snapshots preserve data, not a renderer version.
The redesign therefore applies to both new and previously saved/published
Moonlit Garden invitations when this code is released. This design change was
explicitly approved; it does not migrate or alter saved invitation records.
Other template renderers and the shared audio playback controller are unchanged.

The continuous Editor preview sizes its iframe to the entire invitation document,
not to the visible design canvas. Moonlit Garden's cinematic cover and closing
use `--editor-viewport-height` in that mode; the closing minimum height is bounded
at 420–720px (420–640px on mobile) and may grow for actual text content.
Story, album, event and form sections remain content-sized. This prevents a
viewport-height closing section from expanding with its own iframe and pushing
the photograph and thank-you text far away from the visible lower canvas.

Playfair Display, Be Vietnam Pro and Dancing Script are served through `next/font/google` under their upstream open font licenses. Wedding car, road, botanical wreath and ribbon illustrations are original SVGs. No third-party audio recording is bundled; the browser acceptance suite generates its own short sine-wave fixture.
# Quản trị Cardora

The admin role is stored in `public.cardora_admins`, not in Supabase user metadata.
Apply `20261214150000_admin_authorization.sql` through the normal reviewed migration
process before granting access. The migration does not create an administrator.

To grant the initial administrator, a trusted database operator should use the
Supabase SQL editor or a privileged database connection, after independently
verifying the user's UUID in Supabase Auth:

```sql
insert into public.cardora_admins (user_id)
values ('<verified-auth-user-uuid>'::uuid);
```

To revoke access, a trusted database operator can run
`delete from public.cardora_admins where user_id = '<verified-auth-user-uuid>'::uuid;`.
Do not grant table permissions to `anon`, `authenticated`, or application service
roles, and do not expose database credentials. Protect admin accounts with MFA and
review role assignments regularly. Role checks query the database on each request.
All `/api/admin/*` routes are guarded by the proxy; future handlers must also call
`authorizeAdmin` themselves before accessing data or performing mutations.
