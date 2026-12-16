import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const migration = new URL("../supabase/migrations/20261211100000_payment_foundation.sql", import.meta.url);
const userA = "11111111-1111-4111-8111-111111111111";
const userB = "22222222-2222-4222-8222-222222222222";
const invitationA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const invitationB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const orderA = "aaaaaaaa-1111-4111-8111-111111111111";
const orderB = "bbbbbbbb-2222-4222-8222-222222222222";
let postgres;

function args(sql) {
  return ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", postgres.socket, "-p", String(postgres.port), "-U", "postgres", "-d", "postgres", "-c", sql];
}
function sql(query) {
  return execFileSync(postgres.psql, args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function asUser(user, query) {
  return sql(`set role authenticated; set request.jwt.claim.sub = '${user}'; ${query}`);
}
function insertOrder(id, user, invitation, code, link = `link-${code}`) {
  return `insert into public.payment_orders(id,user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,provider_payment_link_id,expires_at)
    values ('${id}','${user}','${invitation}','basic','wedding-test',99000,${code},'${link}',now() + interval '1 hour')`;
}
function verified(code, link, amount, key) {
  return `select (public.record_verified_payment(${code},'${link}',${amount},'2026-01-01T00:00:00Z','${key}')).status`;
}

before(() => {
  let bindir;
  try { bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim(); }
  catch { return; }
  const data = mkdtempSync(join(tmpdir(), "cardora-payment-pg-"));
  const socket = join(data, "s");
  mkdirSync(socket);
  const port = 54000 + (process.pid % 10000);
  const psql = join(bindir, "psql");
  const pgCtl = join(bindir, "pg_ctl");
  try {
    execFileSync(join(bindir, "initdb"), ["-D", join(data, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(pgCtl, ["-D", join(data, "data"), "-l", join(data, "postgres.log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    postgres = { data, socket, port, psql, pgCtl };
    sql(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table auth.users(id uuid primary key);
      create table public.invitations(id uuid primary key, owner_id uuid not null references auth.users(id), unique(id, owner_id));
      insert into auth.users values ('${userA}'), ('${userB}');
      insert into public.invitations values ('${invitationA}','${userA}'), ('${invitationB}','${userB}');`);
    execFileSync(psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", "postgres", "-d", "postgres", "-f", migration.pathname], { stdio: "pipe" });
    sql(`${insertOrder(orderA, userA, invitationA, 1001)}; ${insertOrder(orderB, userB, invitationB, 1002)};`);
  } catch (error) {
    let details = error.stderr?.toString?.() || error.message;
    try { details += `\n${readFileSync(join(data, "postgres.log"), "utf8")}`; } catch {}
    if (postgres) execFileSync(pgCtl, ["-D", join(data, "data"), "-m", "immediate", "stop"], { stdio: "ignore" });
    rmSync(data, { recursive: true, force: true });
    postgres = null;
    throw new Error(details);
  }
});

after(() => {
  if (!postgres) return;
  execFileSync(postgres.pgCtl, ["-D", join(postgres.data, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(postgres.data, { recursive: true, force: true });
});

test("owners can read only their own orders and cannot write orders or access events", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  assert.equal(asUser(userA, "select count(*) from public.payment_orders"), "1");
  assert.equal(asUser(userA, `select count(*) from public.payment_orders where id = '${orderB}'`), "0");
  assert.throws(() => asUser(userA, insertOrder("cccccccc-1111-4111-8111-111111111111", userA, invitationA, 1003)));
  assert.throws(() => asUser(userA, `update public.payment_orders set status='paid',paid_at=now() where id='${orderA}'`));
  assert.throws(() => asUser(userA, "select * from public.payment_events"));
  assert.throws(() => sql("set role anon; select * from public.payment_orders"));
  assert.throws(() => asUser(userA, verified(1001, "link-1001", 99000, "unauthorized")));
  assert.throws(() => asUser(userA, `select public.record_payment_event('${orderA}','unauthorized','payment.verified')`));
});

test("ownership, amounts, statuses, and provider identifiers are constrained", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  assert.throws(() => sql(insertOrder("cccccccc-1111-4111-8111-111111111111", userA, invitationB, 1003)));
  assert.throws(() => sql(`update public.payment_orders set amount=0 where id='${orderA}'`));
  assert.throws(() => sql(`update public.payment_orders set status='unknown' where id='${orderA}'`));
  assert.throws(() => sql(`update public.payment_orders set fulfillment_status='completed', fulfilled_at=now() where id='${orderA}'`));
  assert.throws(() => sql(insertOrder("cccccccc-1111-4111-8111-111111111111", userA, invitationA, 1001)));
  assert.throws(() => sql(insertOrder("cccccccc-1111-4111-8111-111111111111", userA, invitationA, 1003, "link-1001")));
});

test("verified payments validate identifiers and amounts and never fulfill invitations", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  assert.throws(() => sql(verified(1001, "wrong", 99000, "wrong-link")));
  assert.throws(() => sql(verified(1001, "link-1001", 100, "wrong-amount")));
  assert.equal(sql(`select count(*) from public.payment_events where payment_order_id='${orderA}'`), "0");
  assert.equal(sql(`set role service_role; ${verified(1001, "link-1001", 99000, "event-1001")}`), "paid");
  assert.equal(sql(`select status || '|' || fulfillment_status || '|' || (fulfilled_at is null)::text from public.payment_orders where id='${orderA}'`), "paid|pending|true");
  assert.equal(sql(`set role service_role; ${verified(1001, "link-1001", 99000, "event-1001")}`), "paid");
  assert.equal(sql("select count(*) from public.payment_events where provider_event_key='event-1001'"), "1");
  assert.throws(() => sql(verified(1002, "link-1002", 99000, "event-1001")));
  assert.equal(sql(`select status from public.payment_orders where id='${orderB}'`), "pending");
});

test("event recording is idempotent and rejects a conflicting order or type", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  assert.equal(sql(`set role service_role; select public.record_payment_event('${orderB}','event-1002','payment.received')`), "t");
  assert.equal(sql(`set role service_role; select public.record_payment_event('${orderB}','event-1002','payment.received')`), "f");
  assert.throws(() => sql(`select public.record_payment_event('${orderA}','event-1002','payment.received')`));
  assert.throws(() => sql(`select public.record_payment_event('${orderB}','event-1002','payment.verified')`));
});

test("concurrent verified delivery records exactly one event", async (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  sql(`update public.payment_orders set status='expired' where id='${orderB}'`);
  const results = await Promise.all(Array.from({ length: 8 }, () => execFileAsync(postgres.psql,
    args(`set role service_role; ${verified(1002, "link-1002", 99000, "verified-1002")}`), { encoding: "utf8" })));
  assert.ok(results.every(({ stdout }) => stdout.trim() === "paid"));
  assert.equal(sql("select count(*) from public.payment_events where provider_event_key='verified-1002'"), "1");
});
