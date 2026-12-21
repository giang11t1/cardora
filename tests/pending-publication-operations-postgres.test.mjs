import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherInvitation = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const revision = "2026-01-02T00:00:00Z";
let pg;
const args = (query) => ["-X", "-qAt", "-v", "ON_ERROR_STOP=1",
  "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query];
const sql = (query) => execFileSync(pg.psql, args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const json = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const prepare = (slug, text, invite = invitation, user = owner) =>
  `select public.prepare_pending_publication('${invite}','${user}','${slug}','premium',${json({ title: text })},
    ${json({ color: text })},${json({ image: `${text}.jpg` })},'${revision}')`;
const service = (query) => sql(`set role service_role; ${query}`);

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-pending-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  pg = { dir, socket, port: 54000 + process.pid % 10000, ctl: join(bindir, "pg_ctl"), psql: join(bindir, "psql") };
  execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
  execFileSync(pg.ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${pg.port} -c listen_addresses=''`, "-w", "start"], { stdio: "pipe" });
  pg.started = true;
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.role() returns text language sql as $$ select current_setting('role') $$;
    create table public.invitations(id uuid primary key,owner_id uuid not null,template_id text not null,
      published_template_id text,wedding_slug text,status text,published_at timestamptz,published_snapshot jsonb,
      updated_at timestamptz default now(),unique(id,owner_id));
    create table public.invitation_publication_entitlements(owner_id uuid,invitation_id uuid,source text,
      expires_at timestamptz,status text,package_id text);
    create table public.payment_orders(id uuid primary key,invitation_id uuid,user_id uuid,wedding_slug text,
      plan_key text,status text);
    create table public.payment_preparations(id uuid primary key default gen_random_uuid(), invitation_id uuid, user_id uuid,
      wedding_slug text,status text,expires_at timestamptz,payment_order_id uuid);
    create table public.invitation_rsvps(id uuid primary key,invitation_id uuid,submitted_at timestamptz default now());
    create table public.invitation_published_assets(owner_id uuid,invitation_id uuid,object_name text);
    create function public.lock_wedding_slug(candidate text) returns void language sql as $$
      select pg_advisory_xact_lock(hashtextextended('cardora:wedding-slug:' || candidate,0)) $$;
    create function public.snapshot_storage_paths(snapshot jsonb) returns setof text language sql as $$ select null::text where false $$;
    create function public.check_wedding_slug_available(candidate text, target_id uuid default null)
      returns boolean language sql as $$ select true $$;
    grant execute on function public.check_wedding_slug_available(text,uuid) to authenticated;
    insert into public.invitations(id,owner_id,template_id,status,updated_at) values
      ('${invitation}','${owner}','hy-su','draft','${revision}'),
      ('${otherInvitation}','${other}','hy-su','draft','${revision}');`);
  for (const file of ["20261219100000_invitation_publications.sql", "20261219120000_pending_publication_operations.sql"]) {
    sql(readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
  }
});

after(() => {
  if (!pg) return;
  if (pg.started) execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("two operations retain independent immutable snapshots without publishing or granting entitlement", () => {
  const a = service(prepare("minh-anh-hoang-nam", "first"));
  const b = service(prepare("thu-ha-duc-anh", "second"));
  assert.notEqual(a, b);
  const rows = JSON.parse(sql(`select json_agg(json_build_object('content',content_snapshot,'theme',theme_snapshot,'assets',asset_map)
    order by slug) from public.pending_publication_operations where id in ('${a}','${b}')`));
  assert.deepEqual(rows, [
    { content: { title: "first" }, theme: { color: "first" }, assets: { image: "first.jpg" } },
    { content: { title: "second" }, theme: { color: "second" }, assets: { image: "second.jpg" } },
  ]);
  assert.equal(sql("select count(*) from public.invitation_publications"), "0");
  assert.equal(sql("select count(*) from public.invitation_publication_entitlements"), "0");
  assert.throws(() => sql(`update public.pending_publication_operations set content_snapshot='{}' where id='${a}'`));
  assert.throws(() => sql(`set role service_role; update public.pending_publication_operations set status='released' where id='${a}'`));
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${other}'; select count(*) from public.pending_publication_operations`), "0");
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${owner}'; select count(*) from public.pending_publication_operations`), "2");
});

test("ownership, slug validation and database write permissions are enforced", () => {
  assert.throws(() => service(prepare("wrong-owner", "invalid", invitation, other)));
  assert.throws(() => service(prepare("admin", "invalid")));
  assert.throws(() => sql(`set role authenticated; ${prepare("client-slug", "invalid")}`));
  assert.throws(() => sql(`set role anon; ${prepare("client-slug", "invalid")}`));
  assert.throws(() => sql(`set role service_role; ${prepare("stale-slug", "invalid").replace(revision, "2000-01-01")}`));
  assert.equal(sql("select count(*) from public.pending_publication_operations where slug in ('wrong-owner','client-slug','stale-slug')"), "0");
});

test("legacy, independent and legacy checkout slugs cannot be reserved or bypass reservations", () => {
  sql(`update public.invitations set wedding_slug='legacy-slug' where id='${invitation}';
    insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values ('${invitation}','${owner}','published-slug','hy-su','{}','{}','published',now());
    insert into public.payment_preparations(invitation_id,user_id,wedding_slug,status,expires_at)
    values ('${invitation}','${owner}','checkout-slug','active',now()+interval '1 hour')`);
  for (const slug of ["legacy-slug", "published-slug", "checkout-slug"]) assert.throws(() => service(prepare(slug, "conflict")));
  assert.throws(() => sql(`update public.invitations set wedding_slug='minh-anh-hoang-nam' where id='${invitation}'`));
  assert.throws(() => sql(`insert into public.payment_preparations(invitation_id,user_id,wedding_slug,status,expires_at)
    values ('${invitation}','${owner}','minh-anh-hoang-nam','active',now()+interval '1 hour')`));
  assert.throws(() => sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values ('${invitation}','${owner}','minh-anh-hoang-nam','hy-su','{}','{}','published',now())`));
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${owner}';
    select public.check_wedding_slug_available('minh-anh-hoang-nam','${invitation}')`), "f");
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${owner}';
    select public.check_wedding_slug_available('published-slug',null)`), "f");
});

test("concurrent reservations serialize across different invitations", async () => {
  const results = await Promise.allSettled([
    exec(pg.psql, args(`set role service_role; ${prepare("race-slug", "one")}`)),
    exec(pg.psql, args(`set role service_role; ${prepare("race-slug", "two", otherInvitation, other)}`)),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(sql("select count(*) from public.pending_publication_operations where slug='race-slug' and status='reserved'"), "1");
});

test("pending reservations serialize with legacy and publication slug writers", async () => {
  for (const [slug, competing] of [
    ["race-legacy", `update public.invitations set wedding_slug='race-legacy' where id='${otherInvitation}'`],
    ["race-publication", `insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
      values ('${otherInvitation}','${other}','race-publication','hy-su','{}','{}','published',now())`],
    ["race-checkout", `insert into public.payment_preparations(invitation_id,user_id,wedding_slug,status,expires_at)
      values ('${otherInvitation}','${other}','race-checkout','active',now()+interval '1 hour')`],
  ]) {
    const results = await Promise.allSettled([
      exec(pg.psql, args(`set role service_role; ${prepare(slug, "pending")}`)),
      exec(pg.psql, args(competing)),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1, slug);
  }
});

test("stale repeatable-read snapshots cannot bypass cross-table slug serialization", async () => {
  const start = "begin isolation level repeatable read; select count(*) from public.pending_publication_operations; select pg_sleep(0.2);";
  const results = await Promise.allSettled([
    exec(pg.psql, args(`${start} set local role service_role; ${prepare("race-repeatable", "pending")}; commit`)),
    exec(pg.psql, args(`${start} insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
      values ('${otherInvitation}','${other}','race-repeatable','hy-su','{}','{}','published',now()); commit`)),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(sql(`select (select count(*) from public.pending_publication_operations where slug='race-repeatable')
    + (select count(*) from public.invitation_publications where slug='race-repeatable')`), "1");
});

test("expiration and release retain operation history and cannot free a published slug", () => {
  const expired = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  sql(`insert into public.pending_publication_operations(id,invitation_id,owner_id,slug,plan_key,content_snapshot,theme_snapshot,asset_map,expires_at)
    values ('${expired}','${invitation}','${owner}','expired-slug','basic','{}','{}','{}',now()-interval '1 second')`);
  assert.throws(() => service(prepare("expired-slug", "before-release")));
  assert.equal(service(`select public.release_pending_publication('${expired}','${owner}',true)`), "t");
  assert.equal(sql(`select status from public.pending_publication_operations where id='${expired}'`), "expired");
  const replacement = service(prepare("expired-slug", "replacement"));
  assert.notEqual(expired, replacement);
  assert.equal(service(`select public.release_pending_publication('${replacement}','${owner}',true)`), "f");
  assert.equal(service(`select public.release_pending_publication('${replacement}','${owner}',false)`), "t");
  sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values ('${invitation}','${owner}','expired-slug','hy-su','{}','{}','published',now())`);
  assert.equal(service(`select public.release_pending_publication('${replacement}','${owner}',false)`), "f");
  assert.throws(() => service(prepare("expired-slug", "published")));
});

test("failed preparation rolls back reservation and attached orders remain held", () => {
  assert.throws(() => service(`select public.prepare_pending_publication('${invitation}','${owner}','rollback-slug','basic',
    null,'{}','{}','${revision}')`));
  assert.equal(sql("select count(*) from public.pending_publication_operations where slug='rollback-slug'"), "0");
  const operation = service(prepare("order-slug", "ordered"));
  const order = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  sql(`insert into public.payment_orders(id,invitation_id,user_id,wedding_slug,plan_key,status)
    values ('${order}','${invitation}','${owner}','order-slug','premium','pending')`);
  service(`select public.attach_pending_publication_order('${operation}','${owner}','${order}')`);
  assert.throws(() => service(`select public.release_pending_publication('${operation}','${other}',false)`));
  assert.throws(() => service(`select public.release_pending_publication('${operation}','${owner}',false)`));
  assert.throws(() => sql(`update public.payment_orders set wedding_slug='different-slug' where id='${order}'`));
  assert.throws(() => sql(`insert into public.payment_preparations(invitation_id,user_id,wedding_slug,status,expires_at,payment_order_id)
    values ('${invitation}','${owner}','another-slug','active',now()+interval '1 hour','${order}')`));
  assert.equal(sql(`select status from public.pending_publication_operations where id='${operation}'`), "reserved");
});
