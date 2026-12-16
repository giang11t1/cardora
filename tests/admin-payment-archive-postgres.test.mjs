import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const runAsync = promisify(execFile);
const actor = "11111111-1111-4111-8111-111111111111";
const ids = [1, 2, 3, 4, 5].map((n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`);
let pg;
function args(query) { return ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query]; }
function sql(query) { return execFileSync(pg.psql, args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
function evidence(index) { return { id: ids[index], code: 100 + index, link_id: `link-${index}`, amount: 99000, local_status: "cancelled", provider_status: "CANCELLED", amount_paid: 0, transaction_count: 0 }; }
function archive(...entries) { return `select public.archive_verified_payment_orders('${actor}', '${JSON.stringify(entries)}'::jsonb)`; }
before(() => {
  const bin = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-archive-")), socket = join(dir, "s"), data = join(dir, "data");
  const port = 54000 + process.pid % 10000, ctl = join(bin, "pg_ctl"), psql = join(bin, "psql");
  mkdirSync(socket);
  try {
    execFileSync(join(bin, "initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(ctl, ["-D", data, "-l", join(dir, "log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    pg = { dir, data, socket, port, ctl, psql };
    sql(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key); insert into auth.users values ('${actor}');
      create table public.cardora_admins(user_id uuid primary key); insert into public.cardora_admins values ('${actor}');
      create table public.payment_orders(id uuid primary key, provider text not null, provider_order_code bigint not null, provider_payment_link_id text, amount int not null, status text not null, fulfillment_status text not null, paid_at timestamptz, fulfilled_at timestamptz);
      create table public.payment_events(id bigint generated always as identity primary key, payment_order_id uuid references public.payment_orders(id), event_type text not null);
      ${ids.map((id, i) => `insert into public.payment_orders values ('${id}','payos',${100 + i},'link-${i}',99000,'cancelled','pending',null,null);`).join("")}`);
    execFileSync(psql, [...args("select 1").slice(0, -2), "-f", new URL("../supabase/migrations/20261214200000_admin_payment_archive.sql", import.meta.url).pathname], { stdio: "pipe" });
  } catch (error) {
    if (pg) execFileSync(ctl, ["-D", data, "-m", "immediate", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
});
after(() => { if (pg) { execFileSync(pg.ctl, ["-D", pg.data, "-m", "fast", "-w", "stop"], { stdio: "ignore" }); rmSync(pg.dir, { recursive: true, force: true }); } });

test("archive is restricted, atomic, audited and preserves payment data", () => {
  for (const role of ["anon", "authenticated"]) assert.throws(() => sql(`set role ${role}; ${archive(evidence(0))}`));
  assert.throws(() => sql(`set role service_role; select * from public.payment_archive_audit`));
  assert.throws(() => sql(`set role service_role; ${archive(evidence(0), { ...evidence(1), amount: 1 })}`));
  assert.equal(sql(`select count(*) from public.payment_orders where deleted_at is not null`), "0");
  assert.equal(sql(`set role service_role; ${archive(evidence(0), evidence(1))}`), "2");
  assert.equal(sql(`select count(*) from public.payment_archive_audit where action='archived' and actor_id='${actor}'`), "2");
  assert.equal(sql(`select provider_order_code || '|' || status from public.payment_orders where id='${ids[0]}'`), "100|cancelled");
  assert.throws(() => sql(`set role service_role; ${archive(evidence(0))}`));
});

test("invalid states, evidence and existing payment events prevent archival", () => {
  sql(`update public.payment_orders set status='pending' where id='${ids[2]}'`);
  assert.throws(() => sql(`set role service_role; ${archive(evidence(2))}`));
  sql(`update public.payment_orders set status='cancelled' where id='${ids[2]}'`);
  assert.throws(() => sql(`set role service_role; ${archive({ ...evidence(2), provider_status: null })}`));
  sql(`insert into public.payment_events(payment_order_id,event_type) values ('${ids[2]}','payment.reconciliation')`);
  assert.throws(() => sql(`set role service_role; ${archive(evidence(2))}`));
  sql(`update public.payment_orders set fulfillment_status='processing' where id='${ids[3]}'`);
  assert.throws(() => sql(`set role service_role; ${archive(evidence(3))}`));
});

test("late webhook events reopen archived orders without losing audit history", () => {
  sql(`insert into public.payment_events(payment_order_id,event_type) values ('${ids[0]}','payment.late')`);
  assert.equal(sql(`select deleted_at is null from public.payment_orders where id='${ids[0]}'`), "t");
  assert.equal(sql(`select string_agg(action,',' order by id) from public.payment_archive_audit where order_id='${ids[0]}'`), "archived,reopened");
  assert.throws(() => sql(`set role service_role; ${archive(evidence(0))}`));
  sql(`update public.payment_orders set status='paid',paid_at=now() where id='${ids[1]}'`);
  assert.equal(sql(`select deleted_at is null from public.payment_orders where id='${ids[1]}'`), "t");
});

test("concurrent payment event cannot leave the order archived", async () => {
  const hold = runAsync(pg.psql, args(`begin; ${archive(evidence(4))}; select pg_sleep(0.7); commit`), { encoding: "utf8" });
  await new Promise((resolve) => setTimeout(resolve, 150));
  const event = runAsync(pg.psql, args(`insert into public.payment_events(payment_order_id,event_type) values ('${ids[4]}','payment.late')`), { encoding: "utf8" });
  await Promise.all([hold, event]);
  assert.equal(sql(`select deleted_at is null from public.payment_orders where id='${ids[4]}'`), "t");
  assert.equal(sql(`select count(*) from public.payment_archive_audit where order_id='${ids[4]}'`), "2");
});

test("archive waits for concurrent payment updates and rejects changed state", async () => {
  sql(`delete from public.payment_events where payment_order_id='${ids[2]}'`);
  const payment = runAsync(pg.psql, args(`begin; update public.payment_orders set status='paid',paid_at=now() where id='${ids[2]}'; select pg_sleep(0.7); commit`), { encoding: "utf8" });
  await new Promise((resolve) => setTimeout(resolve, 150));
  const archiveAttempt = runAsync(pg.psql, args(`set role service_role; ${archive(evidence(2))}`), { encoding: "utf8" });
  const [, result] = await Promise.all([payment, archiveAttempt.then(() => "unexpected success", () => "rejected")]);
  assert.equal(result, "rejected");
  assert.equal(sql(`select status || '|' || (deleted_at is null)::text from public.payment_orders where id='${ids[2]}'`), "paid|true");
});
