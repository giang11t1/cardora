import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";

const execFileAsync = promisify(execFile);
const userA = "11111111-1111-4111-8111-111111111111";
const userB = "22222222-2222-4222-8222-222222222222";
const inviteA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const inviteB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const orderA = "aaaaaaaa-1111-4111-8111-111111111111";
let pg;

function args(query) {
  return ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query];
}
function sql(query) {
  return execFileSync(pg.psql, args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function prepare(user, invitation, slug) {
  return `select (public.create_payment_preparation('${user}','${invitation}','basic','${slug}','{"title":"original"}','{"image":"original"}')).id`;
}
function attach(prep, user, order) {
  return `select (public.attach_payment_preparation('${prep}','${user}','${order}')).id`;
}
function release(prep, user) {
  return `select public.release_payment_preparation('${prep}','${user}')`;
}
function service(query) { return sql(`set role service_role; ${query}`); }

before(() => {
  let bindir;
  try { bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim(); }
  catch { return; }
  const dir = mkdtempSync(join(tmpdir(), "cardora-prep-pg-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  const port = 54000 + (process.pid % 10000);
  const psql = join(bindir, "psql");
  const ctl = join(bindir, "pg_ctl");
  try {
    execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    pg = { dir, socket, port, psql, ctl };
    sql(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table auth.users(id uuid primary key);
      create table public.invitations(id uuid primary key, owner_id uuid not null references auth.users(id),
        wedding_slug text unique, unique(id, owner_id));
      insert into auth.users values ('${userA}'), ('${userB}');
      insert into public.invitations(id, owner_id) values ('${inviteA}','${userA}'), ('${inviteB}','${userB}');`);
    for (const file of ["20261211100000_payment_foundation.sql", "20261211110000_payment_preparations.sql"]) {
      execFileSync(psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", "postgres", "-d", "postgres", "-f",
        new URL(`../supabase/migrations/${file}`, import.meta.url).pathname], { stdio: "pipe" });
    }
  } catch (error) {
    let details = error.stderr?.toString?.() || error.message;
    try { details += `\n${readFileSync(join(dir, "log"), "utf8")}`; } catch {}
    if (pg) execFileSync(ctl, ["-D", join(dir, "data"), "-m", "immediate", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
    pg = null;
    throw new Error(details);
  }
});

after(() => {
  if (!pg) return;
  execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("owner validation, RLS and immutable snapshots", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  assert.throws(() => service(prepare(userA, inviteB, "bad-owner")));
  const id = service(prepare(userA, inviteA, "private-slug"));
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${userA}'; select count(*) from public.payment_preparations where id='${id}'`), "1");
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${userB}'; select count(*) from public.payment_preparations where id='${id}'`), "0");
  assert.throws(() => sql(`set role authenticated; update public.payment_preparations set content_snapshot='{}' where id='${id}'`));
  assert.throws(() => sql(`set role service_role; update public.payment_preparations set asset_map='{}' where id='${id}'`));
  assert.throws(() => sql(`set role service_role; delete from public.payment_preparations where id='${id}'`));
  assert.throws(() => sql(`set role authenticated; ${prepare(userA, inviteA, "unauthorized")}`));
  assert.equal(sql(`select (content_snapshot->>'title') || '|' || (asset_map->>'image') from public.payment_preparations where id='${id}'`), "original|original");
});

test("simultaneous reservations for the same slug have one winner", async (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  const results = await Promise.allSettled([
    execFileAsync(pg.psql, args(`set role service_role; ${prepare(userA, inviteA, "race-slug")}`)),
    execFileAsync(pg.psql, args(`set role service_role; ${prepare(userB, inviteB, "race-slug")}`)),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(sql("select count(*) from public.payment_preparations where wedding_slug='race-slug' and status='active'"), "1");
});

test("published slugs and active reservations block competing writes", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  sql(`update public.invitations set wedding_slug='published-slug' where id='${inviteA}'`);
  assert.throws(() => service(prepare(userB, inviteB, "published-slug")));
  service(prepare(userA, inviteA, "reserved-slug"));
  assert.throws(() => sql(`update public.invitations set wedding_slug='reserved-slug' where id='${inviteB}'`));
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${userB}'; select public.check_wedding_slug_available('reserved-slug','${inviteB}')`), "f");
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${userA}'; select public.check_wedding_slug_available('reserved-slug','${inviteA}')`), "t");
});

test("unattached reservations expire after 30 minutes and can be reused", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  const first = service(prepare(userA, inviteA, "expiring-slug"));
  assert.equal(sql(`select extract(epoch from (expires_at-created_at))::integer from public.payment_preparations where id='${first}'`), "1800");
  sql(`update public.payment_preparations set expires_at=now()-interval '1 second' where id='${first}'`);
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${userB}'; select public.check_wedding_slug_available('expiring-slug','${inviteB}')`), "t");
  const second = service(prepare(userB, inviteB, "expiring-slug"));
  assert.notEqual(first, second);
  assert.equal(sql(`select status from public.payment_preparations where id='${first}'`), "expired");
  assert.throws(() => service(attach(first, userA, orderA)));
});

test("order-linked reservations cannot expire or release while payment is unsettled or unfulfilled", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  const prep = service(prepare(userA, inviteA, "paid-slug"));
  sql(`insert into public.payment_orders(id,user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,provider_payment_link_id,expires_at)
    values ('${orderA}','${userA}','${inviteA}','basic','paid-slug',99000,90001,'link-90001',now()+interval '1 hour')`);
  assert.throws(() => service(attach(prep, userB, orderA)));
  assert.equal(service(attach(prep, userA, orderA)), prep);
  sql(`update public.payment_preparations set expires_at=now()-interval '1 second' where id='${prep}'`);
  assert.throws(() => service(release(prep, userA)));
  assert.throws(() => service(prepare(userB, inviteB, "paid-slug")));
  assert.throws(() => sql(`update public.invitations set wedding_slug='paid-slug' where id='${inviteB}'`));
  assert.throws(() => sql(`update public.payment_orders set wedding_slug='different-slug' where id='${orderA}'`));
  service("select public.record_verified_payment(90001,'link-90001',99000,now(),'tx-90001')");
  assert.throws(() => service(release(prep, userA)));
  assert.throws(() => service(prepare(userB, inviteB, "paid-slug")));
  sql(`update public.payment_orders set fulfillment_status='completed', fulfilled_at=now() where id='${orderA}'`);
  assert.equal(service(release(prep, userA)), "t");
  assert.equal(service(release(prep, userA)), "f");
  assert.ok(service(prepare(userB, inviteB, "paid-slug")));
});

test("publication and reservation of the same slug cannot both succeed", async (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  const results = await Promise.allSettled([
    execFileAsync(pg.psql, args(`set role service_role; ${prepare(userA, inviteA, "publish-race")}`)),
    execFileAsync(pg.psql, args(`update public.invitations set wedding_slug='publish-race' where id='${inviteB}'`)),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
});

test("protected asset batches gate attachment and cleanup", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  sql(`create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select, insert, update, delete on storage.objects to authenticated;`);
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211120000_protected_preparation_assets.sql", import.meta.url).pathname], { stdio: "pipe" });
  sql(`create policy broad_existing_policy on storage.objects for all to authenticated using (true) with check (true)`);
  const batch = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const path = `${batch}/${userA}/${inviteA}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
  const map = JSON.stringify({ image: path });
  const begin = `select public.begin_preparation_assets('${batch}','${userA}','${inviteA}','${map}')`;
  assert.throws(() => sql(`set role authenticated; ${begin}`));
  assert.throws(() => service(`select public.begin_preparation_assets('${batch}','${userA}','${inviteB}','${map}')`));
  service(begin);
  assert.throws(() => service(begin));
  const finalize = `select (public.finalize_preparation_assets('${batch}','${userA}','${inviteA}','basic','protected-slug','{}')).id`;
  assert.throws(() => service(finalize));
  assert.equal(sql(`select count(*) from public.payment_preparations where wedding_slug='protected-slug'`), "0");
  sql(`insert into storage.objects(bucket_id,name) values ('payment-preparation-assets','${path}')`);
  assert.equal(sql(`set role authenticated; select count(*) from storage.objects where bucket_id='payment-preparation-assets'`), "0");
  assert.throws(() => sql(`set role authenticated; insert into storage.objects(bucket_id,name) values ('payment-preparation-assets','other')`));
  assert.equal(sql(`set role authenticated; update storage.objects set name='changed' where bucket_id='payment-preparation-assets' returning name`), "");
  assert.equal(sql(`set role authenticated; delete from storage.objects where bucket_id='payment-preparation-assets' returning name`), "");
  const prep = service(finalize);
  assert.equal(sql(`select asset_map->>'image' from public.payment_preparations where id='${prep}'`), path);
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${batch}') is null`), "t");
  const order = "bbbbbbbb-1111-4111-8111-111111111111";
  sql(`insert into public.payment_orders(id,user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
    values ('${order}','${userA}','${inviteA}','basic','protected-slug',99000,90002,now()+interval '1 hour')`);
  service(attach(prep, userA, order));
  sql(`update public.payment_preparations set expires_at=now()-interval '1 second' where id='${prep}'`);
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${batch}') is null`), "t");
  sql(`update public.payment_orders set status='paid',paid_at=now() where id='${order}'`);
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${batch}') is null`), "t");

  const orphan = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  service(`select public.begin_preparation_assets('${orphan}','${userA}','${inviteA}','{}')`);
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${orphan}') is null`), "t");
  sql(`update public.payment_preparation_asset_batches set created_at=now()-interval '31 minutes' where id='${orphan}'`);
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${orphan}')`), "{}");
  assert.throws(() => service(`select public.finalize_preparation_assets('${orphan}','${userA}','${inviteA}','basic','late-slug','{}')`));
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${orphan}')`), "{}");
  assert.throws(() => service(prepare(userA, inviteA, "old-rpc-blocked")));

  const expiring = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  service(`select public.begin_preparation_assets('${expiring}','${userA}','${inviteA}','{}')`);
  const expiringPrep = service(`select (public.finalize_preparation_assets('${expiring}','${userA}','${inviteA}','basic','cleanup-slug','{}')).id`);
  sql(`update public.payment_preparations set expires_at=now()-interval '1 second' where id='${expiringPrep}'`);
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${expiring}')`), "{}");
  assert.equal(sql(`select status from public.payment_preparations where id='${expiringPrep}'`), "expired");
});

test("prepared order creation is atomic, owner-bound and verifies protected assets", async (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211130000_create_prepared_payment_orders.sql", import.meta.url).pathname], { stdio: "pipe" });
  const batch = "99999999-9999-4999-8999-999999999999";
  const path = `${batch}/${userA}/${inviteA}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
  service(`select public.begin_preparation_assets('${batch}','${userA}','${inviteA}','${JSON.stringify({ image: path })}')`);
  sql(`insert into storage.objects(bucket_id,name) values ('payment-preparation-assets','${path}')`);
  const prep = service(`select (public.finalize_preparation_assets('${batch}','${userA}','${inviteA}','premium','checkout-slug','{}')).id`);
  const call = (user, code) => `select public.create_prepared_payment_order('${prep}','${user}',${code})`;
  assert.throws(() => sql(`set role authenticated; ${call(userA, 90004)}`));
  assert.throws(() => service(call(userB, 90004)));
  sql(`delete from storage.objects where bucket_id='payment-preparation-assets' and name='${path}'`);
  assert.throws(() => service(call(userA, 90004)));
  assert.equal(sql(`select count(*) from public.payment_orders where wedding_slug='checkout-slug'`), "0");
  sql(`insert into storage.objects(bucket_id,name) values ('payment-preparation-assets','${path}')`);
  const results = await Promise.all([
    execFileAsync(pg.psql, args(`set role service_role; ${call(userA, 90004)}`)),
    execFileAsync(pg.psql, args(`set role service_role; ${call(userA, 90005)}`)),
  ]);
  const values = results.map((result) => JSON.parse(result.stdout));
  assert.equal(values.filter((v) => v.created).length, 1);
  assert.equal(values[0].order_id, values[1].order_id);
  const order = values[0].order_id;
  assert.equal(sql(`select amount || '|' || currency from public.payment_orders where id='${order}'`), "199000|VND");
  assert.equal(sql(`select payment_order_id from public.payment_preparations where id='${prep}'`), order);
  assert.equal(service(`select public.claim_preparation_assets_cleanup('${batch}') is null`), "t");
  assert.throws(() => service(`select public.store_prepared_payment_link('${order}','${userB}','link','https://example.test','qr',(select expires_at from public.payment_orders where id='${order}'))`));
  service(`select public.store_prepared_payment_link('${order}','${userA}','link','https://example.test','qr',(select expires_at from public.payment_orders where id='${order}'))`);
  assert.equal(sql(`select provider_qr_code from public.payment_orders where id='${order}'`), "qr");
  assert.throws(() => service(`select public.store_prepared_payment_link('${order}','${userA}','other','https://example.test','qr',(select expires_at from public.payment_orders where id='${order}'))`));
  const expiredBatch = "88888888-8888-4888-8888-888888888888";
  service(`select public.begin_preparation_assets('${expiredBatch}','${userA}','${inviteA}','{}')`);
  const expiredPrep = service(`select (public.finalize_preparation_assets('${expiredBatch}','${userA}','${inviteA}','basic','expired-checkout','{}')).id`);
  sql(`update public.payment_preparations set expires_at=now()-interval '1 second' where id='${expiredPrep}'`);
  assert.throws(() => service(`select public.create_prepared_payment_order('${expiredPrep}','${userA}',90006)`));
  assert.equal(sql("select count(*) from public.payment_orders where provider_order_code=90006"), "0");
});

test("unresolved orders for one invitation cannot be duplicated across preparations", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  sql("update public.payment_orders set status='cancelled', paid_at=null, fulfillment_status='pending', fulfilled_at=null");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211140000_one_unresolved_payment_per_invitation.sql", import.meta.url).pathname], { stdio: "pipe" });
  sql(`insert into public.payment_orders(user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
    values ('${userA}','${inviteA}','basic','one',99000,90010,now()+interval '1 hour')`);
  assert.throws(() => sql(`insert into public.payment_orders(user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
    values ('${userA}','${inviteA}','basic','two',99000,90011,now()+interval '1 hour')`));
  sql("update public.payment_orders set status='paid',paid_at=now() where provider_order_code=90010");
  assert.throws(() => sql(`insert into public.payment_orders(user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
    values ('${userA}','${inviteA}','basic','two',99000,90011,now()+interval '1 hour')`));
});

let cancelCode = 91000;
function cancellationFixture(withSnapshot = false, withAsset = false, plan = "basic") {
  const code = cancelCode++;
  const invite = sql(`insert into public.invitations(id, owner_id) values (gen_random_uuid(),'${userA}') returning id`);
  const batch = sql("select gen_random_uuid()");
  const slug = `cancel-${code}`;
  const assetPath = `${userA}/${invite}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
  const protectedPath = `${batch}/${assetPath}`;
  const assetMap = withAsset ? JSON.stringify({ image: protectedPath }) : "{}";
  service(`select public.begin_preparation_assets('${batch}','${userA}','${invite}','${assetMap}')`);
  if (withAsset) sql(`insert into storage.objects(bucket_id,name) values ('payment-preparation-assets','${protectedPath}')`);
  const snapshot = withSnapshot ? JSON.stringify({ id: invite, owner_id: userA, content: {}, theme_configuration: {} }) : "{}";
  const prep = service(`select (public.finalize_preparation_assets('${batch}','${userA}','${invite}','${plan}','${slug}','${snapshot}')).id`);
  const result = JSON.parse(service(`select public.create_prepared_payment_order('${prep}','${userA}',${code})`));
  service(`select public.store_prepared_payment_link('${result.order_id}','${userA}','link-${code}','https://example.test','qr',
    (select expires_at from public.payment_orders where id='${result.order_id}'))`);
  return { ...result, prep, invite, code, slug, batch, assetPath, protectedPath };
}
function cancel(fixture, { user = userA, status = "CANCELLED", paid = "0", link = `link-${fixture.code}`, amount = 99000, event = `cancel-${fixture.code}` } = {}) {
  return `select (public.cancel_verified_payment_order('${fixture.order_id}','${user}',${fixture.code},'${link}',${amount},'${status}',${paid},'${event}')).status`;
}

test("verified cancellation is atomic, owner-bound and idempotent", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211150000_atomic_payment_cancellation.sql", import.meta.url).pathname], { stdio: "pipe" });
  const f = cancellationFixture();
  assert.throws(() => sql(`set role authenticated; ${cancel(f)}`));
  assert.throws(() => sql(`set role anon; ${cancel(f)}`));
  assert.throws(() => service(cancel(f, { user: userB })));
  assert.throws(() => service(cancel(f, { link: "wrong" })));
  assert.throws(() => service(cancel(f, { amount: 1 })));
  assert.throws(() => service(cancel(f, { paid: "1" })));
  assert.throws(() => service(cancel(f, { paid: "null" })));
  assert.throws(() => service(cancel(f, { status: "PENDING" })));
  assert.equal(sql(`select status from public.payment_orders where id='${f.order_id}'`), "pending");
  assert.equal(sql(`select status from public.payment_preparations where id='${f.prep}'`), "active");
  assert.equal(service(cancel(f)), "cancelled");
  assert.equal(service(cancel(f)), "cancelled");
  assert.equal(sql(`select status from public.payment_preparations where id='${f.prep}'`), "released");
  assert.equal(sql(`select count(*) from public.payment_events where payment_order_id='${f.order_id}' and event_type='payment.cancelled'`), "1");
  assert.throws(() => service(cancel(f, { event: "different" })));
  assert.throws(() => service(`select public.record_verified_payment(${f.code},'link-${f.code}',99000,now(),'late-${f.code}')`));
  assert.equal(sql(`select count(*) from public.payment_events where provider_event_key='late-${f.code}'`), "0");
  const replacementBatch = sql("select gen_random_uuid()");
  service(`select public.begin_preparation_assets('${replacementBatch}','${userA}','${f.invite}','{}')`);
  const replacement = service(`select (public.finalize_preparation_assets('${replacementBatch}',
    '${userA}','${f.invite}','basic','${f.slug}','{}')).id`);
  assert.ok(replacement);
  const next = JSON.parse(service(`select public.create_prepared_payment_order('${replacement}','${userA}',${cancelCode++})`));
  assert.notEqual(next.order_id, f.order_id);
});

test("expiry succeeds only with final zero-payment evidence; paid and conflicted events stay held", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  const expired = cancellationFixture();
  assert.equal(service(cancel(expired, { status: "EXPIRED" })), "expired");
  assert.equal(service(cancel(expired, { status: "EXPIRED" })), "expired");
  const paid = cancellationFixture();
  service(`select public.record_verified_payment(${paid.code},'link-${paid.code}',99000,now(),'paid-${paid.code}')`);
  assert.throws(() => service(cancel(paid)));
  sql(`update public.payment_orders set fulfillment_status='completed', fulfilled_at=now() where id='${paid.order_id}'`);
  assert.throws(() => service(cancel(paid)));
  assert.equal(sql(`select status from public.payment_preparations where id='${paid.prep}'`), "active");
  const collision = cancellationFixture();
  assert.throws(() => service(cancel(collision, { event: `paid-${paid.code}` })));
  assert.equal(sql(`select status from public.payment_orders where id='${collision.order_id}'`), "pending");
  assert.equal(sql(`select status from public.payment_preparations where id='${collision.prep}'`), "active");
  const unresolved = cancellationFixture();
  sql(`update public.payment_orders set status='failed' where id='${unresolved.order_id}'`);
  assert.throws(() => service(cancel(unresolved)));
  assert.equal(sql(`select status from public.payment_preparations where id='${unresolved.prep}'`), "active");
});

test("concurrent payment and cancellation cannot both commit", async (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  const f = cancellationFixture();
  const results = await Promise.allSettled([
    execFileAsync(pg.psql, args(`set role service_role; ${cancel(f)}`)),
    execFileAsync(pg.psql, args(`set role service_role; select public.record_verified_payment(${f.code},'link-${f.code}',99000,now(),'race-${f.code}')`)),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const state = sql(`select o.status || '|' || p.status from public.payment_orders o join public.payment_preparations p on p.payment_order_id=o.id where o.id='${f.order_id}'`);
  assert.ok(["cancelled|released", "paid|active"].includes(state));
  assert.equal(sql(`select count(*) from public.payment_events where payment_order_id='${f.order_id}'`), "1");
});

test("verified webhook transactions and cancellation serialize without releasing a paid reservation", async (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211160000_payment_webhook_cancellation_guard.sql", import.meta.url).pathname], { stdio: "pipe" });
  const confirmed = cancellationFixture();
  service(`select public.record_payment_event('${confirmed.order_id}','webhook-${confirmed.code}','payment.webhook')`);
  assert.throws(() => service(cancel(confirmed)));
  assert.equal(sql(`select status from public.payment_preparations where id='${confirmed.prep}'`), "active");

  const mismatch = cancellationFixture();
  service(`select public.record_payment_event('${mismatch.order_id}','mismatch-${mismatch.code}','payment.reconciliation')`);
  assert.throws(() => service(cancel(mismatch)));
  assert.equal(sql(`select status from public.payment_preparations where id='${mismatch.prep}'`), "active");

  const raced = cancellationFixture();
  const results = await Promise.allSettled([
    execFileAsync(pg.psql, args(`set role service_role; ${cancel(raced)}`)),
    execFileAsync(pg.psql, args(`set role service_role; select public.record_payment_event('${raced.order_id}','webhook-${raced.code}','payment.webhook')`)),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const state = sql(`select o.status || '|' || p.status from public.payment_orders o join public.payment_preparations p on p.payment_order_id=o.id where o.id='${raced.order_id}'`);
  assert.ok(["cancelled|released", "pending|active"].includes(state));
  if (state === "cancelled|released") assert.throws(() => service(`select public.record_payment_event('${raced.order_id}','retry-${raced.code}','payment.webhook')`));
});

test("fulfillment claims, retries and publication completion are atomic and service-only", async (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  sql(`alter table public.invitations add column status text not null default 'draft',
      add column published_at timestamptz, add column published_snapshot jsonb;
    create function auth.role() returns text language sql stable as $$ select current_setting('role') $$;
    create table public.invitation_publication_entitlements(owner_id uuid, invitation_id uuid, source text,
      package_id text, status text, expires_at timestamptz, unique(owner_id, invitation_id, source));
    create table public.invitation_published_assets(owner_id uuid, invitation_id uuid, object_name text);`);
  const hardening = readFileSync(new URL("../supabase/migrations/20261209060000_harden_wedding_publishing.sql", import.meta.url), "utf8");
  sql(hardening.slice(hardening.indexOf("create or replace function public.snapshot_storage_paths"),
    hardening.indexOf("create or replace function public.is_published_invitation_asset")));
  const publisher = readFileSync(new URL("../supabase/migrations/20261209080000_publishing_rsvp_postgres_compat.sql", import.meta.url), "utf8");
  sql(publisher.slice(0, publisher.indexOf("-- The earlier rate-limit function")));
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211170000_payment_fulfillment_foundation.sql", import.meta.url).pathname], { stdio: "pipe" });

  const claim = (f) => `select public.claim_payment_fulfillment('${f.order_id}')`;
  const pay = (f) => service(`select public.record_verified_payment(${f.code},'link-${f.code}',99000,now(),'fulfilled-paid-${f.code}')`);
  const getClaim = (f) => JSON.parse(service(claim(f)));
  const snapshot = {
    version: 1, title: "Wedding", theme_configuration: {},
    content: { version: 1, artwork: null, draft: {}, images: {}, wedding: {
      id: "wedding", couple: { bride: { name: "", fullName: "", introduction: "", photo: "" },
        groom: { name: "", fullName: "", introduction: "", photo: "" },
        headline: "", date: "", heroImage: "", closingMessage: "" },
      events: [], loveStory: [], gallery: [], theme: {}, music: {}, rsvp: { enabled: false, maxGuests: 1, deadline: null },
      guestbook: { enabled: false, entries: [] }, gift: {}, sections: { rsvp: false, guestbook: false },
    } },
  };
  const complete = (f, token, body = snapshot, paths = "array[]::text[]") =>
    `select public.complete_payment_fulfillment('${f.order_id}','${token}','${JSON.stringify(body)}'::jsonb,${paths})`;
  const fail = (f, token, code = "copy_failed") => `select public.fail_payment_fulfillment('${f.order_id}','${token}','${code}')`;
  const entitlement = (f) => sql(`insert into public.invitation_publication_entitlements values
    ('${userA}','${f.invite}','payment','basic','active',now()+interval '90 days')`);

  const unpaid = cancellationFixture(true);
  assert.throws(() => service(claim(unpaid)));
  assert.throws(() => sql(`set role authenticated; ${claim(unpaid)}`));
  assert.throws(() => sql(`set role anon; ${claim(unpaid)}`));
  assert.throws(() => sql(`set role service_role; select * from public.payment_fulfillment_attempts`));

  const f = cancellationFixture(true);
  pay(f);
  assert.throws(() => sql(`set role service_role; update public.payment_orders set fulfillment_status='completed', fulfilled_at=now() where id='${f.order_id}'`));
  const claims = await Promise.all([
    execFileAsync(pg.psql, args(`set role service_role; ${claim(f)}`)),
    execFileAsync(pg.psql, args(`set role service_role; ${claim(f)}`)),
  ]);
  const states = claims.map((result) => JSON.parse(result.stdout.trim()));
  assert.deepEqual(states.map((state) => state.status).sort(), ["claimed", "processing"]);
  const first = states.find((state) => state.status === "claimed").token;
  assert.throws(() => sql(`set role authenticated; ${fail(f, first)}`));
  assert.throws(() => service(complete(f, first)));
  assert.equal(sql(`select status || '|' || fulfillment_status from public.payment_orders where id='${f.order_id}'`), "paid|processing");
  assert.equal(sql(`select status from public.payment_preparations where id='${f.prep}'`), "active");
  service(fail(f, first));
  service(fail(f, first));
  assert.equal(sql(`select status || '|' || fulfillment_status from public.payment_orders where id='${f.order_id}'`), "paid|failed");
  const second = getClaim(f).token;
  assert.notEqual(first, second);
  assert.throws(() => service(complete(f, first)));
  sql(`update public.payment_fulfillment_attempts set lease_expires_at=clock_timestamp()-interval '1 second' where token='${second}'`);
  assert.throws(() => service(fail(f, second)));
  const third = getClaim(f).token;
  assert.notEqual(second, third);
  assert.throws(() => service(complete(f, second)));
  entitlement(f);
  assert.throws(() => service(complete(f, third, snapshot, "array['unprepared.jpg']")));
  assert.throws(() => service(complete(f, third, {})));
  assert.equal(sql(`select status from public.invitations where id='${f.invite}'`), "draft");
  service(complete(f, third));
  service(complete(f, third));
  assert.equal(getClaim(f).status, "completed");
  assert.equal(sql(`select status || '|' || fulfillment_status from public.payment_orders where id='${f.order_id}'`), "paid|completed");
  assert.equal(sql(`select status || '|' || wedding_slug from public.invitations where id='${f.invite}'`), `published|${f.slug}`);
  assert.throws(() => sql(`set role service_role; update public.payment_orders set fulfillment_status='pending', fulfilled_at=null where id='${f.order_id}'`));
  assert.equal(sql(`select status from public.payment_preparations where id='${f.prep}'`), "active");

  const reconciliation = cancellationFixture(true);
  pay(reconciliation);
  service(`select public.record_payment_event('${reconciliation.order_id}','fulfillment-mismatch-${reconciliation.code}','payment.reconciliation')`);
  assert.throws(() => service(claim(reconciliation)));
  assert.equal(sql(`select status from public.payment_preparations where id='${reconciliation.prep}'`), "active");

  const late = cancellationFixture(true);
  pay(late);
  const lateToken = getClaim(late).token;
  entitlement(late);
  service(`select public.record_payment_event('${late.order_id}','fulfillment-late-${late.code}','payment.late')`);
  assert.throws(() => service(complete(late, lateToken)));
  assert.equal(sql(`select status || '|' || fulfillment_status from public.payment_orders where id='${late.order_id}'`), "paid|processing");

  const assets = cancellationFixture(true, true);
  pay(assets);
  sql(`delete from storage.objects where bucket_id='payment-preparation-assets' and name='${assets.protectedPath}'`);
  assert.throws(() => service(claim(assets)));
  sql(`insert into storage.objects(bucket_id,name) values ('payment-preparation-assets','${assets.protectedPath}'), ('invitation-assets','${assets.assetPath}')`);
  const assetToken = getClaim(assets).token;
  entitlement(assets);
  const assetSnapshot = { ...snapshot, theme_configuration: { image: `storage://${assets.assetPath}` } };
  assert.throws(() => service(complete(assets, assetToken, assetSnapshot)));
  service(complete(assets, assetToken, assetSnapshot, `array['${assets.assetPath}']`));
  assert.equal(sql(`select count(*) from public.invitation_published_assets where invitation_id='${assets.invite}' and object_name='${assets.assetPath}'`), "1");
});

test("claim-scoped publication assets and entitlement commit are protected and retry-safe", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211180000_payment_fulfillment_assets.sql", import.meta.url).pathname], { stdio: "pipe" });
  const f = cancellationFixture(true, true);
  service(`select public.record_verified_payment(${f.code},'link-${f.code}',99000,now(),'claim-paid-${f.code}')`);
  const claim = () => JSON.parse(service(`select public.claim_payment_fulfillment('${f.order_id}')`));
  const prepare = (token) => `select public.prepare_payment_fulfillment('${f.order_id}','${token}')`;
  const first = claim().token;
  assert.throws(() => sql(`set role authenticated; ${prepare(first)}`));
  const firstMap = JSON.parse(service(prepare(first))).asset_map;
  assert.deepEqual(firstMap, JSON.parse(service(prepare(first))).asset_map);
  const firstPath = firstMap.image;
  assert.notEqual(firstPath, f.assetPath);
  assert.throws(() => sql(`set role authenticated; insert into storage.objects(bucket_id,name) values ('invitation-assets','${firstPath}')`));
  sql(`insert into storage.objects(bucket_id,name) values ('invitation-assets','${firstPath}')`);
  assert.equal(sql(`set role authenticated; update storage.objects set name='changed' where name='${firstPath}' returning name`), "");
  assert.equal(sql(`set role authenticated; delete from storage.objects where name='${firstPath}' returning name`), "");
  sql(`update public.payment_fulfillment_attempts set lease_expires_at=clock_timestamp()-interval '1 second' where token='${first}'`);
  const second = claim().token;
  assert.throws(() => service(prepare(first)));
  const path = JSON.parse(service(prepare(second))).asset_map.image;
  assert.notEqual(path, firstPath);
  sql(`insert into storage.objects(bucket_id,name) values ('invitation-assets','${path}')`);
  const snapshot = { version: 1, title: "Wedding", theme_configuration: { image: `storage://${path}` },
    content: { version: 1, artwork: null, draft: {}, images: {}, wedding: {
      id: "wedding", couple: { bride: { name: "", fullName: "", introduction: "", photo: "" },
        groom: { name: "", fullName: "", introduction: "", photo: "" },
        headline: "", date: "", heroImage: "", closingMessage: "" },
      events: [], loveStory: [], gallery: [], theme: {}, music: {}, rsvp: { enabled: false, maxGuests: 1, deadline: null },
      guestbook: { enabled: false, entries: [] }, gift: {}, sections: { rsvp: false, guestbook: false },
    } } };
  const complete = (token, body = snapshot, asset = path) => `select public.complete_payment_fulfillment('${f.order_id}','${token}','${JSON.stringify(body)}',array['${asset}'])`;
  assert.throws(() => service(complete(first, snapshot, firstPath)));
  assert.throws(() => service(complete(second, {}, path)));
  assert.equal(sql(`select count(*) from public.invitation_publication_entitlements where invitation_id='${f.invite}'`), "0");
  sql(`insert into public.invitation_publication_entitlements values
    ('${userA}','${f.invite}','payment','premium','active',now()+interval '120 days')`);
  const previousExpiry = sql(`select expires_at::text from public.invitation_publication_entitlements where invitation_id='${f.invite}'`);
  service(complete(second));
  const expiry = sql(`select expires_at::text from public.invitation_publication_entitlements where invitation_id='${f.invite}'`);
  assert.equal(expiry, previousExpiry);
  assert.equal(sql(`select package_id from public.invitation_publication_entitlements where invitation_id='${f.invite}'`), "basic");
  service(complete(second));
  assert.equal(sql(`select expires_at::text from public.invitation_publication_entitlements where invitation_id='${f.invite}'`), expiry);
  assert.equal(sql(`select status || '|' || fulfillment_status from public.payment_orders where id='${f.order_id}'`), "paid|completed");

  for (const [plan, amount, interval] of [["basic", 99000, "90 days"], ["premium", 199000, "365 days"], ["luxury", 349000, "3 years"]]) {
    const paid = cancellationFixture(true, false, plan);
    service(`select public.record_verified_payment(${paid.code},'link-${paid.code}',${amount},now(),'plan-paid-${paid.code}')`);
    const lease = JSON.parse(service(`select public.claim_payment_fulfillment('${paid.order_id}')`)).token;
    service(`select public.prepare_payment_fulfillment('${paid.order_id}','${lease}')`);
    const noAssetSnapshot = { ...snapshot, theme_configuration: {} };
    service(`select public.complete_payment_fulfillment('${paid.order_id}','${lease}','${JSON.stringify(noAssetSnapshot)}',array[]::text[])`);
    assert.equal(sql(`select package_id || '|' || (expires_at > now()+interval '${interval}'-interval '1 minute')::text
      from public.invitation_publication_entitlements where invitation_id='${paid.invite}'`), `${plan}|true`);
  }
});

test("durable recovery dispatch backs off, caps retries, and reclaims abandoned fulfillment", async (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211190000_payment_fulfillment_recovery.sql", import.meta.url).pathname], { stdio: "pipe" });
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261211200000_payment_entitlement_validation.sql", import.meta.url).pathname], { stdio: "pipe" });
  const legacyBatch = "11111111-2222-4333-8444-555555555555";
  service(`select public.begin_preparation_assets('${legacyBatch}','${userA}','${inviteA}','{}')`);
  const legacyPrep = service(`select (public.finalize_preparation_assets('${legacyBatch}','${userA}','${inviteA}','basic','legacy-version','{}')).id`);
  assert.equal(sql(`select entitlement_version is null from public.payment_preparations where id='${legacyPrep}'`), "t");
  const validatedBatch = "22222222-3333-4444-8555-666666666666";
  service(`select public.begin_preparation_assets('${validatedBatch}','${userA}','${inviteA}','{}')`);
  const validatedPrep = service(`select (public.finalize_preparation_assets('${validatedBatch}','${userA}','${inviteA}','basic','validated-version','{}',1)).id`);
  assert.equal(sql(`select entitlement_version from public.payment_preparations where id='${validatedPrep}'`), "1");

  const f = cancellationFixture(true);
  service(`select public.record_verified_payment(${f.code},'link-${f.code}',99000,now(),'recovery-paid-${f.code}')`);
  const lease = JSON.parse(service(`select public.claim_payment_fulfillment('${f.order_id}')`)).token;
  sql(`update public.payment_fulfillment_attempts set lease_expires_at=clock_timestamp()-interval '1 second' where token='${lease}'`);
  sql(`alter table public.payment_orders disable trigger payment_orders_set_updated_at;
    update public.payment_orders set updated_at=clock_timestamp()-interval '2 minutes' where id='${f.order_id}';
    alter table public.payment_orders enable trigger payment_orders_set_updated_at;`);
  const dispatch = `select public.dispatch_payment_fulfillment_recovery(25)`;
  assert.throws(() => sql(`set role authenticated; ${dispatch}`));
  assert.throws(() => service(`select public.dispatch_payment_fulfillment_recovery(26)`));
  const concurrent = await Promise.all([
    execFileAsync(pg.psql, args(`set role service_role; ${dispatch}`)),
    execFileAsync(pg.psql, args(`set role service_role; ${dispatch}`)),
  ]);
  assert.equal(concurrent.flatMap((result) => result.stdout.trim().split("\n")).filter((id) => id === f.order_id).length, 1);
  assert.ok(!service(dispatch).split("\n").includes(f.order_id));
  const reclaim = JSON.parse(service(`select public.claim_payment_fulfillment('${f.order_id}')`));
  assert.equal(reclaim.status, "claimed");
  assert.notEqual(reclaim.token, lease);
  service(`select public.fail_payment_fulfillment('${f.order_id}','${reclaim.token}','publication_failed')`);
  sql(`alter table public.payment_orders disable trigger payment_orders_set_updated_at;
    update public.payment_orders set updated_at=clock_timestamp()-interval '2 minutes' where id='${f.order_id}';
    alter table public.payment_orders enable trigger payment_orders_set_updated_at;`);
  sql(`update public.payment_fulfillment_recovery_dispatches set dispatch_count=5, next_attempt_at=now()-interval '1 second' where payment_order_id='${f.order_id}'`);
  assert.ok(!service(dispatch).split("\n").includes(f.order_id));
  sql(`update public.payment_fulfillment_recovery_dispatches set window_started_at=now()-interval '25 hours' where payment_order_id='${f.order_id}'`);
  assert.ok(service(dispatch).split("\n").includes(f.order_id));
  assert.equal(sql(`select dispatch_count from public.payment_fulfillment_recovery_dispatches where payment_order_id='${f.order_id}'`), "1");
  service(`select public.record_payment_event('${f.order_id}','recovery-mismatch-${f.code}','payment.reconciliation')`);
  sql(`update public.payment_fulfillment_recovery_dispatches set next_attempt_at=now()-interval '1 second' where payment_order_id='${f.order_id}'`);
  assert.ok(!service(dispatch).split("\n").includes(f.order_id));

  const blocked = cancellationFixture(true);
  service(`select public.record_verified_payment(${blocked.code},'link-${blocked.code}',99000,now(),'blocked-paid-${blocked.code}')`);
  sql(`update public.payment_preparations set entitlement_version=1 where id='${blocked.prep}'`);
  sql(`update public.payment_orders set amount=1 where id='${blocked.order_id}'`);
  assert.deepEqual(JSON.parse(service(`select public.claim_payment_fulfillment('${blocked.order_id}')`)), { status: "blocked" });
  assert.equal(sql(`select fulfillment_status from public.payment_orders where id='${blocked.order_id}'`), "failed");
  assert.equal(sql(`select failure_code from public.payment_fulfillment_attempts where payment_order_id='${blocked.order_id}'`), "entitlement_invalid");
  assert.ok(!service(dispatch).split("\n").includes(blocked.order_id));
  assert.deepEqual(JSON.parse(service(`select public.claim_payment_fulfillment('${blocked.order_id}')`)), { status: "blocked" });
});

test("new payment snapshots require the saved revision at finalization and order attachment", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  sql("alter table public.invitations add column updated_at timestamptz not null default now()");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261214110000_payment_snapshot_revision.sql", import.meta.url).pathname], { stdio: "pipe" });
  const invite = sql(`insert into public.invitations(id, owner_id) values (gen_random_uuid(),'${userA}') returning id`);
  const batch = sql("select gen_random_uuid()");
  const revision = sql(`select updated_at::text from public.invitations where id='${invite}'`);
  const snapshot = JSON.stringify({ id: invite, owner_id: userA, updated_at: revision, effective_snapshot_version: 1 });
  service(`select public.begin_preparation_assets('${batch}','${userA}','${invite}','{}')`);
  sql(`update public.invitations set updated_at=updated_at+interval '1 second' where id='${invite}'`);
  assert.throws(() => service(`select public.finalize_preparation_assets('${batch}','${userA}','${invite}','basic','revision-check','${snapshot}',1)`));
  assert.equal(sql(`select count(*) from public.payment_preparations where invitation_id='${invite}'`), "0");
  sql(`update public.invitations set updated_at='${revision}' where id='${invite}'`);
  const prep = service(`select (public.finalize_preparation_assets('${batch}','${userA}','${invite}','basic','revision-check','${snapshot}',1)).id`);
  sql(`update public.invitations set updated_at=updated_at+interval '1 second' where id='${invite}'`);
  assert.throws(() => service(`select public.create_prepared_payment_order('${prep}','${userA}',999991`));
  assert.equal(sql(`select count(*) from public.payment_orders where invitation_id='${invite}'`), "0");
  sql(`update public.invitations set updated_at='${revision}' where id='${invite}'`);
  const created = JSON.parse(service(`select public.create_prepared_payment_order('${prep}','${userA}',999992)`));
  sql(`update public.invitations set updated_at=updated_at+interval '1 second' where id='${invite}'`);
  const resumed = JSON.parse(service(`select public.create_prepared_payment_order('${prep}','${userA}',999993)`));
  assert.equal(resumed.order_id, created.order_id);
  assert.equal(resumed.created, false);
});

test("server pricing preserves legacy orders, verifies recorded amounts and protects new orders", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  const legacy = cancellationFixture(true);
  const publishedSnapshot = JSON.stringify({
    version: 1, title: "Wedding", theme_configuration: {},
    content: { version: 1, artwork: null, draft: {}, images: {}, wedding: {
      id: "wedding", couple: { bride: { name: "", fullName: "", introduction: "", photo: "" },
        groom: { name: "", fullName: "", introduction: "", photo: "" },
        headline: "", date: "", heroImage: "", closingMessage: "" },
      events: [], loveStory: [], gallery: [], theme: {}, music: {}, rsvp: { enabled: false, maxGuests: 1, deadline: null },
      guestbook: { enabled: false, entries: [] }, gift: {}, sections: { rsvp: false, guestbook: false },
    } },
  });
  const complete = (orderId, claim) => service(`select public.complete_payment_fulfillment('${orderId}','${claim.token}','${publishedSnapshot}'::jsonb,array[]::text[])`);
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261217110000_server_priced_payment_orders.sql", import.meta.url).pathname], { stdio: "pipe" });
  const resumed = JSON.parse(service(`select public.create_prepared_payment_order('${legacy.prep}','${userA}',999801,129000)`));
  assert.equal(resumed.order_id, legacy.order_id);
  assert.equal(resumed.created, false);
  assert.equal(sql(`select amount from public.payment_orders where id='${legacy.order_id}'`), "99000");
  assert.throws(() => service(`select public.create_prepared_payment_order('${legacy.prep}','${userA}',999801)`));
  assert.throws(() => sql(`set role authenticated; select public.create_prepared_payment_order('${legacy.prep}','${userA}',999801,129000)`));
  assert.throws(() => sql(`update public.payment_orders set amount=129000 where id='${legacy.order_id}'`));
  assert.throws(() => service(`select public.record_verified_payment(${legacy.code},'link-${legacy.code}',129000,now(),'legacy-mismatch')`));
  service(`select public.record_verified_payment(${legacy.code},'link-${legacy.code}',99000,now(),'legacy-verified')`);
  const legacyClaim = JSON.parse(service(`select public.claim_payment_fulfillment('${legacy.order_id}')`));
  assert.equal(legacyClaim.status, "claimed");
  complete(legacy.order_id, legacyClaim);
  assert.equal(sql(`select amount || '|' || fulfillment_status from public.payment_orders where id='${legacy.order_id}'`), "99000|completed");

  for (const [index, plan, amount] of [[0, "basic", 129000], [1, "premium", 249000], [2, "luxury", 349000]]) {
    const invite = sql(`insert into public.invitations(id, owner_id) values (gen_random_uuid(),'${userA}') returning id`);
    const batch = sql("select gen_random_uuid()");
    const slug = `new-price-${plan}`;
    const revision = sql(`select updated_at::text from public.invitations where id='${invite}'`);
    const snapshot = JSON.stringify({ id: invite, owner_id: userA, content: {}, theme_configuration: {}, updated_at: revision, effective_snapshot_version: 1 });
    service(`select public.begin_preparation_assets('${batch}','${userA}','${invite}','{}')`);
    const prep = service(`select (public.finalize_preparation_assets('${batch}','${userA}','${invite}','${plan}','${slug}','${snapshot}',1)).id`);
    const call = `select public.create_prepared_payment_order('${prep}','${userA}',${999810 + index},${amount})`;
    assert.throws(() => sql(`set role anon; ${call}`));
    const created = JSON.parse(service(call));
    assert.equal(created.created, true);
    assert.equal(sql(`select amount from public.payment_orders where id='${created.order_id}'`), String(amount));
    assert.throws(() => sql(`update public.payment_orders set amount=1 where id='${created.order_id}'`));
    service(`select public.store_prepared_payment_link('${created.order_id}','${userA}','new-${plan}','https://example.test','qr',
      (select expires_at from public.payment_orders where id='${created.order_id}'))`);
    service(`select public.record_verified_payment(${999810 + index},'new-${plan}',${amount},now(),'verified-${plan}')`);
    const claim = JSON.parse(service(`select public.claim_payment_fulfillment('${created.order_id}')`));
    assert.equal(claim.status, "claimed");
    complete(created.order_id, claim);
    assert.equal(sql(`select o.fulfillment_status || '|' || i.status || '|' || e.package_id || '|' || e.status
      from public.payment_orders o join public.invitations i on i.id=o.invitation_id
      join public.invitation_publication_entitlements e on e.invitation_id=i.id where o.id='${created.order_id}'`),
    `completed|published|${plan}|active`);
  }
});

test("transfer details are stored atomically with their owner-bound provider link", (t) => {
  if (!pg) return t.skip("PostgreSQL server tools are unavailable.");
  execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-f",
    new URL("../supabase/migrations/20261225100000_payment_transfer_details.sql", import.meta.url).pathname], { stdio: "pipe" });
  const invitation = randomUUID(), order = randomUUID(), code = 999900;
  sql(`insert into public.invitations(id,owner_id) values ('${invitation}','${userA}');
    insert into public.payment_orders(id,user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
    values ('${order}','${userA}','${invitation}','basic','transfer-details-test',129000,${code},now()+interval '1 hour')`);
  const details = { orderCode: code, paymentLinkId: "transfer-link", amount: 129000,
    bin: "970422", accountName: "Provider holder", accountNumber: "00CARD123", description: "Exact provider description" };
  const call = (owner, value) => `select public.store_prepared_payment_link_details('${order}','${owner}',
    'transfer-link','https://example.test','qr',(select expires_at from public.payment_orders where id='${order}'),
    '${JSON.stringify(value)}'::jsonb)`;
  assert.throws(() => sql(`set role authenticated; ${call(userA, details)}`));
  assert.throws(() => service(call(userB, details)));
  for (const invalid of [{ ...details, orderCode: code + 1 }, { ...details, amount: 1 }, { ...details, paymentLinkId: "wrong-link" },
    { ...details, accountName: null }, { ...details, accountNumber: 123 }, { ...details, description: null }]) {
    assert.throws(() => service(call(userA, invalid)));
    assert.equal(sql(`select provider_payment_link_id is null from public.payment_orders where id='${order}'`), "t");
  }
  service(call(userA, details));
  assert.deepEqual(JSON.parse(sql(`select provider_transfer_details from public.payment_orders where id='${order}'`)), details);
  assert.throws(() => service(call(userA, { ...details, accountNumber: "00OTHER" })), "cannot replace an existing link or its transfer details");
});
