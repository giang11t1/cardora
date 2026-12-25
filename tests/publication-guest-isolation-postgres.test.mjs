import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  invitation: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  a: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  b: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  legacy: "abababab-abab-4bab-8bab-abababababab",
  basic: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  expired: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  hidden: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  unpaid: "17171717-1717-4717-8717-171717171717",
  eventA: "event-a",
  eventB: "event-b",
  key: "12121212-1212-4212-8212-121212121212",
};
const snapshot = (name, { rsvp = true, guestbook = true, ceremonySelectionEnabled } = {}) => ({
  version: 1,
  title: name,
  content: {
    wedding: {
      couple: { bride: { name }, groom: { name: `Groom ${name}` } },
      events: [{ id: "event-a", visible: true }, { id: "event-b", visible: true }],
      rsvp: { enabled: rsvp, maxGuests: 8, deadline: "2099-12-10T23:59:00+07:00" },
      guestbook: { enabled: guestbook, entries: [] },
      sections: { rsvp, guestbook },
    },
  },
  theme_configuration: {
    effects: { guestbook: guestbook },
    liveWishes: { guestbookEnabled: guestbook, enabled: guestbook, allowSubmissions: guestbook },
    ...(ceremonySelectionEnabled === undefined ? {} : { rsvpCeremonySelectionEnabled: ceremonySelectionEnabled }),
  },
});

test("legacy RSVP submissions remain paid-checked, idempotent, and attached to the legacy publication", () => {
  const key = "13131313-1313-4313-8313-131313131313";
  sql(trustedSql(`
    select public.submit_public_wedding_rsvp('guest-legacy','Legacy guest',true,1,'both','${key}');
    select public.submit_public_wedding_rsvp('guest-legacy','Legacy guest',true,1,'both','${key}');
  `));
  assert.equal(sql(`select count(*) from public.invitation_rsvps where publication_id='${ids.legacy}'`), "1");
  assert.equal(sql(`select full_name from public.invitation_rsvps where publication_id='${ids.legacy}'`), "Legacy guest");
});
const json = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
let pg;
const sql = (query) => {
  try {
    return execFileSync(pg.psql, ["-X", "-qAt", "-v", "ON_ERROR_STOP=1",
      "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch (error) {
    throw new Error(error.stderr?.toString() || error.message, { cause: error });
  }
};
const trustedSql = (query) => `set request.jwt.claim.role = 'service_role'; ${query}`;

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-public-guests-"));
  const socket = join("/tmp", `cpg${process.pid}`);
  mkdirSync(socket);
  pg = { dir, socket, port: 56000 + process.pid % 8000, ctl: join(bindir, "pg_ctl"), psql: join(bindir, "psql") };
  execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
  execFileSync(pg.ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${pg.port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
  try {
    sql(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.role() returns text language sql stable as $$
        select current_setting('request.jwt.claim.role', true)
      $$;
      create table public.invitation_publications(
        id uuid primary key, invitation_id uuid not null, owner_id uuid not null, slug text not null unique,
        template_id text not null default 'template',
        published_snapshot jsonb not null, status text not null, legacy boolean not null default false,
        expires_at timestamptz, created_at timestamptz not null default now());
      create table public.invitations(
        id uuid primary key, owner_id uuid not null, wedding_slug text not null,
        status text not null, published_at timestamptz, published_snapshot jsonb not null);
      create table public.invitation_publication_entitlements(
        publication_id uuid, invitation_id uuid not null, owner_id uuid not null, source text not null,
        package_id text not null, status text not null, expires_at timestamptz not null,
        created_at timestamptz not null default now());
      create table public.payment_orders(
        id uuid primary key, publication_id uuid, invitation_id uuid not null, user_id uuid not null,
        wedding_slug text not null, plan_key text not null, status text not null, fulfillment_status text not null,
        paid_at timestamptz, fulfilled_at timestamptz);
      create table public.invitation_rsvps(
        id uuid primary key default gen_random_uuid(), invitation_id uuid not null, publication_id uuid,
        full_name text not null, attending boolean not null, attendee_count integer not null,
        guest_side text not null, submitted_at timestamptz not null default now(), submission_key text not null,
        constraint invitation_rsvps_invitation_id_submission_key_key unique(invitation_id, submission_key));
      create function public.link_legacy_publication() returns trigger language plpgsql as $$
        begin
          if new.publication_id is null then
            select p.id into new.publication_id from public.invitation_publications p
            where p.invitation_id = new.invitation_id and p.legacy;
          end if;
          return new;
        end
      $$;
      create trigger rsvp_link_legacy_publication before insert on public.invitation_rsvps
        for each row execute function public.link_legacy_publication();
      create table public.invitation_guestbook_entries(
        id uuid primary key default gen_random_uuid(), publication_id uuid not null,
        author_name text not null, message text not null, created_at timestamptz not null default now());
      create function public.paid_entitlement_unexpired(entitlement_status text, expiration timestamptz, checked_at timestamptz)
        returns boolean language sql immutable as $$ select entitlement_status='active' and expiration>checked_at $$;
      create function public.invitation_paid_access(target_id uuid, target_owner uuid)
        returns boolean language sql stable as $$ select true $$;
    `);
    execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(pg.port),
      "-U", "postgres", "-d", "postgres", "-f",
      new URL("../supabase/migrations/20261222120000_publication_guest_isolation.sql", import.meta.url).pathname],
    { stdio: "pipe" });
    execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(pg.port),
      "-U", "postgres", "-d", "postgres", "-f",
      new URL("../supabase/migrations/20261224100000_rsvp_ceremony_configuration.sql", import.meta.url).pathname],
    { stdio: "pipe" });
    const orders = ["a", "b", "basic", "expired", "legacy"].map((key, index) => {
      const plans = { a: "premium", b: "luxury", basic: "basic", expired: "premium", legacy: "premium" };
      return `('${String(index + 1).padStart(8, "0")}-1111-4111-8111-111111111111','${ids[key]}','${ids.invitation}','${ids.owner}','guest-${key}','${plans[key]}','paid','completed',now(),now())`;
    }).join(",");
    const publications = [
      ["a", "guest-a", "published", "premium", 60, snapshot("Bride A", { ceremonySelectionEnabled: true })],
      ["b", "guest-b", "published", "luxury", 90, snapshot("Bride B", { ceremonySelectionEnabled: false })],
      ["basic", "guest-basic", "published", "basic", 60, snapshot("Basic", { guestbook: false })],
      ["expired", "guest-expired", "published", "premium", -1, snapshot("Expired")],
      ["hidden", "guest-hidden", "unpublished", "premium", 60, snapshot("Hidden")],
      ["unpaid", "guest-unpaid", "published", "premium", 60, snapshot("Unpaid")],
      ["legacy", "guest-legacy", "published", "premium", 60, snapshot("Legacy")],
    ].map(([key, slug, status, , days, contents]) =>
      `('${ids[key]}','${ids.invitation}','${ids.owner}','${slug}',${json(contents)},'${status}',${key === "legacy"},now()+interval '${days} days')`).join(",");
    sql(`insert into public.invitation_publications(id,invitation_id,owner_id,slug,published_snapshot,status,legacy,expires_at) values ${publications};
      insert into public.invitation_publication_entitlements(publication_id,invitation_id,owner_id,source,package_id,status,expires_at)
      values ${["a", "b", "basic", "expired", "legacy"].map((key) => {
        const plans = { a: "premium", b: "luxury", basic: "basic", expired: "premium", legacy: "premium" };
        const status = key === "expired" ? "expired" : "active";
        const days = key === "expired" ? -1 : 60;
        return `('${ids[key]}','${ids.invitation}','${ids.owner}','payment','${plans[key]}','${status}',now()+interval '${days} days')`;
      }).join(",")};
      insert into public.payment_orders(id,publication_id,invitation_id,user_id,wedding_slug,plan_key,status,fulfillment_status,paid_at,fulfilled_at)
      values ${orders};
      insert into public.invitations(id,owner_id,wedding_slug,status,published_at,published_snapshot)
      values ('${ids.invitation}','${ids.owner}','guest-legacy','published',now(),${json(snapshot("Legacy"))});`);
    // Production legacy entitlements intentionally have no publication_id.
    sql(`update public.invitation_publication_entitlements set publication_id=null where publication_id='${ids.legacy}'`);
    assert.equal(JSON.parse(sql(`select public.get_published_invitation('guest-legacy')`)).plan, "premium");
    assert.throws(() => sql(trustedSql(`select public.submit_public_wedding_rsvp(
      'guest-legacy','Regression',true,1,'both','${ids.key}')`)), /Published invitation not found/);
    sql(`insert into public.invitation_rsvps(invitation_id,publication_id,full_name,attending,attendee_count,guest_side,submission_key)
      values('${ids.invitation}','${ids.b}','Existing RSVP',true,2,'both','10101010-1010-4010-8010-101010101010')`);
    const existingRecords = sql("select jsonb_agg(to_jsonb(r) order by id) from public.invitation_rsvps r");
    execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(pg.port),
      "-U", "postgres", "-d", "postgres", "-f",
      new URL("../supabase/migrations/20261224140000_publication_rsvp_resolution.sql", import.meta.url).pathname],
    { stdio: "pipe" });
    assert.equal(sql("select jsonb_agg(to_jsonb(r) order by id) from public.invitation_rsvps r"), existingRecords);
    const protectedTables = ["invitation_publications", "invitation_publication_entitlements", "payment_orders", "invitation_guestbook_entries"];
    const beforeMigration = protectedTables.map((table) => sql(`select jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text) from public.${table} r`));
    const metadataQuery = `select jsonb_agg(jsonb_build_object('identity', pg_get_function_identity_arguments(p.oid),
      'result', pg_get_function_result(p.oid), 'owner', p.proowner, 'security_definer', p.prosecdef,
      'configuration', p.proconfig, 'acl', p.proacl::text) order by p.proname)
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in ('get_publication_guestbook','submit_publication_guestbook')`;
    const originalMetadata = sql(metadataQuery);
    execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(pg.port),
      "-U", "postgres", "-d", "postgres", "-f",
      new URL("../supabase/migrations/20261225120000_publication_guestbook_compatibility.sql", import.meta.url).pathname],
    { stdio: "pipe" });
    assert.deepEqual(protectedTables.map((table) => sql(`select jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text) from public.${table} r`)), beforeMigration);
    assert.equal(sql(metadataQuery), originalMetadata);
  } catch (error) {
    const log = readFileSync(join(dir, "log"), "utf8");
    execFileSync(pg.ctl, ["-D", join(dir, "data"), "-m", "immediate", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
    rmSync(socket, { recursive: true, force: true });
    pg = null;
    throw new Error(`${error.message}\n${log}`, { cause: error });
  }
});

after(() => {
  if (!pg) return;
  execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
  rmSync(pg.socket, { recursive: true, force: true });
});

test("publication RSVP inserts and idempotency keys stay scoped to the exact publication", () => {
  sql(trustedSql(`
    select public.submit_publication_wedding_rsvp('${ids.a}','guest-a','Guest A',true,2,'bride','${ids.key}',
      '[{"eventId":"event-a","attendeeCount":2},{"eventId":"event-b","attendeeCount":1}]');
    select public.submit_publication_wedding_rsvp('${ids.a}','guest-a','Guest A',true,2,'bride','${ids.key}',
      '[{"eventId":"event-a","attendeeCount":2},{"eventId":"event-b","attendeeCount":1}]');
    select public.submit_publication_wedding_rsvp('${ids.b}','guest-b','Guest B',true,1,'groom','${ids.key}',
      '[]');
  `));
  const result = JSON.parse(sql(`select json_agg(json_build_object(
    'publication_id',publication_id,'full_name',full_name,'event_responses',event_responses
  ) order by publication_id) from public.invitation_rsvps where publication_id in ('${ids.a}','${ids.b}')
    and submission_key='${ids.key}'`));
  assert.equal(result.length, 2);
  assert.equal(result.find((row) => row.full_name === "Guest A").publication_id, ids.a);
  assert.equal(result.find((row) => row.full_name === "Guest B").publication_id, ids.b);
  assert.deepEqual(result.find((row) => row.full_name === "Guest B").event_responses, []);
});

test("deployed RSVP RPC signatures remain callable and isolate responses without a publication identifier", () => {
  sql(trustedSql(`select public.submit_public_wedding_rsvp(
    'guest-b','Older client',false,0,'both','16161616-1616-4616-8616-161616161616');
    select public.submit_legacy_wedding_rsvp_with_ceremonies(
      'guest-a','Older ceremony client',true,2,'both','18181818-1818-4818-8818-181818181818',
      '[{"eventId":"event-a","attendeeCount":2}]');
  `));
  assert.equal(sql(`select publication_id from public.invitation_rsvps
    where submission_key='16161616-1616-4616-8616-161616161616'`), ids.b);
  assert.equal(sql(`select publication_id from public.invitation_rsvps
    where submission_key='18181818-1818-4818-8818-181818181818'`), ids.a);
  assert.throws(() => sql(`set request.jwt.claim.role='anon'; select public.submit_public_wedding_rsvp(
    'guest-b','Not trusted',false,0,'both','19191919-1919-4919-8919-191919191919')`), /trusted server boundary/);
});

test("RSVP uses the legacy public snapshot rather than editable invitation fields", () => {
  sql(`update public.invitations set status='draft', wedding_slug='changed-draft', published_at=null
    where id='${ids.invitation}'`);
  sql(trustedSql(`select public.submit_publication_wedding_rsvp(
    '${ids.legacy}','guest-legacy','<Mai Anh>',false,0,'both','14141414-1414-4414-8414-141414141414','[]')`));
  assert.equal(sql(`select full_name from public.invitation_rsvps
    where submission_key='14141414-1414-4414-8414-141414141414' and publication_id='${ids.legacy}'`), "Mai Anh");
  assert.throws(() => sql(trustedSql(`select public.submit_publication_wedding_rsvp(
    '${ids.legacy}','guest-legacy','<>',false,0,'both','15151515-1515-4515-8515-151515151515','[]')`)), /Invalid RSVP/);
});

test("ceremony configuration is opt-in and selections belong to the exact snapshot", () => {
  const call = (publicationId, slug, events, key = "34343434-3434-4434-8434-343434343434") => sql(trustedSql(
    `select public.submit_publication_wedding_rsvp('${publicationId}','${slug}','Guest',true,1,'both','${key}', '${events}'::jsonb);`,
  ));
  assert.throws(() => call(ids.a, "guest-a", "[]"), /Invalid ceremony selection/);
  assert.throws(() => call(ids.b, "guest-b", '[{"eventId":"event-a","attendeeCount":1}]'), /Invalid ceremony selection/);
  sql(`update public.invitation_publications set published_snapshot = jsonb_set(published_snapshot,'{theme_configuration,weddingEvents}','[{"id":"only-a","visible":true},{"id":"hidden","visible":false}]') where id='${ids.a}'`);
  assert.throws(() => call(ids.a, "guest-a", '[{"eventId":"event-a","attendeeCount":1}]'), /Invalid ceremony selection/);
  assert.throws(() => call(ids.a, "guest-a", '[{"eventId":"hidden","attendeeCount":1}]'), /Invalid ceremony selection/);
  call(ids.a, "guest-a", '[{"eventId":"only-a","attendeeCount":1}]');
  sql(`update public.invitation_publications set published_snapshot = published_snapshot #- '{theme_configuration,weddingEvents}' where id='${ids.a}'`);
  const missing = snapshot("No configuration");
  sql(`update public.invitation_publications set published_snapshot = ${json(missing)} where id='${ids.b}'`);
  call(ids.b, "guest-b", "[]");
  assert.throws(() => call(ids.b, "guest-b", '[{"eventId":"event-a","attendeeCount":1}]'), /Invalid ceremony selection/);
});

test("RSVP rejects manipulated identities, invalid ceremonies, expired, unpaid, unpublished, and Basic plans", () => {
  const call = (publicationId, slug, events = "[]") => sql(trustedSql(
    `select public.submit_publication_wedding_rsvp('${publicationId}','${slug}','Guest',true,1,'both','${ids.key}', '${events}'::jsonb);`,
  ));
  assert.throws(() => call(ids.a, "guest-b"), /Published publication not found/);
  assert.throws(() => call(ids.a, "guest-a", '[{"eventId":"not-an-event","attendeeCount":1}]'), /Invalid ceremony selection/);
  assert.throws(() => call(ids.basic, "guest-basic"), /qualifying plan/);
  assert.throws(() => call(ids.unpaid, "guest-unpaid"), /Publication entitlement is unavailable/);
  assert.throws(() => call(ids.expired, "guest-expired"), /Published publication not found|Publication entitlement is unavailable|Publication has expired/);
  assert.throws(() => call(ids.hidden, "guest-hidden"), /Published publication not found/);
});

test("deadline and legacy ceremony selections are enforced without rewriting earlier responses", () => {
  sql(`update public.invitation_publications set published_snapshot = jsonb_set(published_snapshot,'{theme_configuration,rsvpCeremonySelectionEnabled}','true') where id='${ids.legacy}'`);
  const call = (events) => sql(trustedSql(`select public.submit_legacy_wedding_rsvp_with_ceremonies(
    'guest-legacy','Legacy selection',true,1,'both','35353535-3535-4535-8535-353535353535','${events}'::jsonb)`));
  assert.throws(() => call("[]"), /Invalid ceremony selection/);
  call('[{"eventId":"event-a","attendeeCount":1}]');
  call('[{"eventId":"event-b","attendeeCount":1}]');
  assert.equal(sql(`select event_responses->0->>'eventId' from public.invitation_rsvps where submission_key='35353535-3535-4535-8535-353535353535'`), "event-a");
  sql(`update public.invitation_publications set published_snapshot = jsonb_set(published_snapshot,'{content,wedding,rsvp,deadline}','"2000-01-01T00:00:00Z"') where id='${ids.b}'`);
  assert.throws(() => sql(trustedSql(`select public.submit_publication_wedding_rsvp('${ids.b}','guest-b','Late',true,1,'both','36363636-3636-4636-8636-363636363636','[]')`)), /deadline/);
  const shifted = { content: { wedding: { couple: { date: "2000-12-18T17:00:00+07:00" }, rsvp: { deadline: "2000-12-10T23:59:00+07:00" } }, draft: { date: "2099-12-18" } }, theme_configuration: {} };
  sql(`select public.validate_publication_rsvp_deadline(${json(shifted)})`);
  assert.throws(() => sql(`select public.validate_publication_rsvp_deadline(${json({ ...shifted, theme_configuration: { textFields: { "rsvp:deadline": "2000-01-01T00:00:00Z" } } })})`), /deadline/);
});

test("guestbook reads and writes stay publication-bound and only expose safe message fields", () => {
  const responseA = sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-a','Guest A','For publication A')`));
  const responseB = sql(trustedSql(`select public.submit_publication_guestbook('${ids.b}','guest-b','Guest B','For publication B')`));
  assert.match(responseA, /For publication A/);
  assert.match(responseB, /For publication B/);
  const listA = JSON.parse(sql(trustedSql(`select public.get_publication_guestbook('${ids.a}','guest-a')`)));
  const listB = JSON.parse(sql(trustedSql(`select public.get_publication_guestbook('${ids.b}','guest-b')`)));
  assert.equal(listA.length, 1);
  assert.equal(listA[0].name, "Guest A");
  assert.equal("owner_id" in listA[0], false);
  assert.equal(listB.length, 1);
  assert.equal(listB[0].message, "For publication B");
  assert.equal(sql(trustedSql(`select public.get_publication_guestbook('${ids.a}','guest-b') is null`)), "t");
  assert.equal(sql(trustedSql(`select public.get_publication_guestbook('${ids.basic}','guest-basic') is null`)), "t");
  assert.equal(sql(trustedSql(`select public.get_publication_guestbook('${ids.unpaid}','guest-unpaid') is null`)), "t");
  assert.throws(() => sql(trustedSql(`select public.submit_publication_guestbook('${ids.expired}','guest-expired','Name','Message')`)),
    /Published Guestbook is unavailable/);
  sql(`update public.invitation_publications
    set published_snapshot = jsonb_set(published_snapshot,'{title}','\"Updated A\"')
    where id='${ids.a}'`);
  assert.equal(sql(`select count(*) from public.invitation_guestbook_entries where publication_id='${ids.a}'`), "1");
  assert.equal(sql(`select count(*) from public.invitation_rsvps where publication_id='${ids.a}'`), "3");
});

test("legacy Premium and Luxury wishes persist without republishing or changing payment rows", () => {
  const snapshotBefore = sql(`select published_snapshot from public.invitation_publications where id='${ids.legacy}'`);
  const paymentBefore = sql(`select jsonb_agg(to_jsonb(o) order by id) from public.payment_orders o`);
  for (const plan of ["premium", "luxury"]) {
    if (plan === "luxury") sql(`update public.invitation_publication_entitlements set package_id='luxury' where publication_id is null;
      update public.payment_orders set plan_key='luxury' where publication_id='${ids.legacy}'`);
    sql(trustedSql(`select public.submit_publication_guestbook('${ids.legacy}','guest-legacy','Legacy ${plan}','Legacy wishes')`));
    assert.equal(JSON.parse(sql(trustedSql(`select public.get_publication_guestbook('${ids.legacy}','guest-legacy')`))).length, plan === "premium" ? 1 : 2);
  }
  assert.equal(sql(`select published_snapshot from public.invitation_publications where id='${ids.legacy}'`), snapshotBefore);
  sql(`update public.invitation_publication_entitlements set package_id='premium' where publication_id is null;
    update public.payment_orders set plan_key='premium' where publication_id='${ids.legacy}'`);
  assert.equal(sql(`select jsonb_agg(to_jsonb(o) order by id) from public.payment_orders o`), paymentBefore);
});

test("missing historical flags and disabled floating effects retain Guestbook; explicit disabling remains authoritative", () => {
  const original = sql(`select published_snapshot from public.invitation_publications where id='${ids.a}'`);
  try {
    sql(`update public.invitation_publications set published_snapshot=published_snapshot
      #- '{theme_configuration,liveWishes}' #- '{content,wedding,guestbook}' #- '{content,wedding,sections,guestbook}'
      where id='${ids.a}'`);
    sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-a','Old config','Default enabled')`));
    sql(`update public.invitation_publications set published_snapshot=jsonb_set(published_snapshot,'{theme_configuration,liveWishes}',
      '{"guestbookEnabled":true,"enabled":false,"allowSubmissions":true}') where id='${ids.a}'`);
    sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-a','Static','No floating effects')`));
    sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-a','Multiline',E'First line\\nSecond line\\tWith tab')`));
    assert.ok(JSON.parse(sql(trustedSql(`select public.get_publication_guestbook('${ids.a}','guest-a')`))).some((entry) => entry.message === "First line\nSecond line\tWith tab"));
    for (const path of ["{theme_configuration,liveWishes,guestbookEnabled}", "{content,wedding,guestbook,enabled}", "{content,wedding,sections,guestbook}"]) {
      sql(`update public.invitation_publications set published_snapshot=${json(JSON.parse(original))} where id='${ids.a}';
        update public.invitation_publications set published_snapshot=jsonb_set(published_snapshot,'${path}','false') where id='${ids.a}'`);
      assert.equal(sql(trustedSql(`select public.get_publication_guestbook('${ids.a}','guest-a') is null`)), "t");
      assert.throws(() => sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-a','Disabled','Must reject')`)), /unavailable/);
    }
    sql(`update public.invitation_publications set published_snapshot=${json(JSON.parse(original))} where id='${ids.a}';
      update public.invitation_publications set published_snapshot=jsonb_set(published_snapshot,'{content,draft}',
      '{"visibleSections":["rsvp"]}') where id='${ids.a}'`);
    assert.equal(sql(trustedSql(`select public.get_publication_guestbook('${ids.a}','guest-a') is null`)), "t");
    sql(`update public.invitation_publications set published_snapshot=${json(JSON.parse(original))} where id='${ids.a}';
      update public.invitation_publications set published_snapshot=jsonb_set(published_snapshot,'{theme_configuration,liveWishes,allowSubmissions}','false') where id='${ids.a}'`);
    assert.ok(Array.isArray(JSON.parse(sql(trustedSql(`select public.get_publication_guestbook('${ids.a}','guest-a')`)))));
    assert.throws(() => sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-a','Read only','Must reject')`)), /not accepting/);
  } finally { sql(`update public.invitation_publications set published_snapshot=${json(JSON.parse(original))} where id='${ids.a}'`); }
});

test("Guestbook blocks Basic, unpaid, expired, unpublished, mismatched and untrusted calls; upgrade uses exact publication", () => {
  for (const key of ["basic", "unpaid", "expired", "hidden"]) {
    assert.throws(() => sql(trustedSql(`select public.submit_publication_guestbook('${ids[key]}','guest-${key}','Name','Rejected')`)), /unavailable/);
  }
  assert.throws(() => sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-b','Name','Rejected')`)), /unavailable/);
  assert.throws(() => sql(`set request.jwt.claim.role='anon'; select public.submit_publication_guestbook('${ids.a}','guest-a','Name','Rejected')`), /trusted server boundary/);
  for (const message of ["<script>", "\u0001message"]) {
    assert.throws(() => sql(trustedSql(`select public.submit_publication_guestbook('${ids.a}','guest-a','Name','${message}')`)), /Invalid guestbook/);
  }
  const original = sql(`select published_snapshot from public.invitation_publications where id='${ids.basic}'`);
  try {
    sql(`update public.invitation_publications set published_snapshot=${json(snapshot("Upgrade"))} where id='${ids.basic}';
      update public.invitation_publication_entitlements set package_id='premium' where publication_id='${ids.basic}';
      update public.payment_orders set plan_key='premium' where publication_id='${ids.basic}'`);
    sql(trustedSql(`select public.submit_publication_guestbook('${ids.basic}','guest-basic','Upgraded','Premium now')`));
    const messages = JSON.parse(sql(trustedSql(`select public.get_publication_guestbook('${ids.basic}','guest-basic')`)));
    assert.equal(messages.length, 1);
    assert.equal(messages[0].name, "Upgraded");
  } finally {
    sql(`update public.invitation_publications set published_snapshot=${json(JSON.parse(original))} where id='${ids.basic}';
      update public.invitation_publication_entitlements set package_id='basic' where publication_id='${ids.basic}';
      update public.payment_orders set plan_key='basic' where publication_id='${ids.basic}'`);
  }
});

test("public resolver exposes only the safe publication plan and existing publication snapshot", () => {
  const result = JSON.parse(sql(`select public.get_published_invitation('guest-a')`));
  assert.equal(result.publication_id, ids.a);
  assert.equal(result.plan, "premium");
  assert.equal(result.snapshot.content.wedding.couple.bride.name, "Bride A");
  assert.equal("owner_id" in result, false);
  const legacy = JSON.parse(sql(`select public.get_published_invitation('guest-legacy')`));
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.publication_id, ids.legacy);
  assert.equal(legacy.plan, "premium");
  assert.equal(sql(`select public.get_published_invitation('guest-unpaid') is null`), "t");
});

test("release preflight and postflight scripts execute strictly read-only with compatible function fingerprints", () => {
  for (const file of ["guestbook-preflight.sql", "guestbook-postflight.sql"]) {
    const script = readFileSync(new URL(`../supabase/verification/${file}`, import.meta.url), "utf8");
    assert.match(script, /begin transaction read only;/i);
    assert.match(script, /rollback;/i);
    const output = sql(script);
    assert.match(output, /PASS/);
    assert.match(output, /d3544d41ecabe50a1a9aa7894c8b59d6/);
    assert.match(output, /33ed714018f6358563355bca18c92093/);
  }
});
