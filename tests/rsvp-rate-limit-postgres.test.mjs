import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";

const execFileAsync = promisify(execFile);
const migrationPath = new URL("../supabase/migrations/20261210090000_fix_invitation_rsvp_rate_limit_attempts.sql", import.meta.url);
let postgres;

function runPsql(sql) {
  return execFileSync(postgres.psql, [
    "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", postgres.socket,
    "-p", String(postgres.port), "-U", "postgres", "-d", "postgres", "-c", sql,
  ], { encoding: "utf8" }).trim();
}

function key(number) { return String(number).padStart(64, "0"); }
function consume(keyValue) {
  return runPsql(`select public.consume_invitation_rsvp_rate_limit('${keyValue}')::text`);
}
function attempts(keyValue) {
  return Number(runPsql(`select attempts from public.invitation_rsvp_rate_limits where client_key = '${keyValue}'`));
}

before(() => {
  let bindir;
  try { bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim(); }
  catch { return; }
  const data = mkdtempSync(join(tmpdir(), "cardora-rsvp-postgres-"));
  const socket = join(data, "s");
  mkdirSync(socket);
  const port = 54000 + (process.pid % 10000);
  const psql = join(bindir, "psql");
  const initdb = join(bindir, "initdb");
  const pgCtl = join(bindir, "pg_ctl");
  try {
    execFileSync(initdb, ["-D", join(data, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(pgCtl, ["-D", join(data, "data"), "-l", join(data, "postgres.log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    postgres = { data, socket, port, psql, pgCtl };
    runPsql("create role anon; create role authenticated; create role service_role");
    runPsql(`create table public.invitation_rsvp_rate_limits (
      client_key text primary key check (char_length(client_key) = 64),
      window_started_at timestamptz not null default pg_catalog.now(),
      attempts integer not null check (attempts between 1 and 11)
    ); alter table public.invitation_rsvp_rate_limits enable row level security`);
    execFileSync(psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", "postgres", "-d", "postgres", "-f", migrationPath.pathname], { stdio: "ignore" });
  } catch (error) {
    const logPath = join(data, "postgres.log");
    let details = error.stderr?.toString?.() || error.message;
    try { details += `\n${readFileSync(logPath, "utf8")}`; } catch {}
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

test("real PostgreSQL initializes the first rate-limit row at one attempt", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  const clientKey = key(1);
  assert.equal(consume(clientKey), "true");
  assert.equal(attempts(clientKey), 1);
});

test("real PostgreSQL allows ten requests, rejects the eleventh and increments atomically", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  const clientKey = key(2);
  const results = Array.from({ length: 11 }, () => consume(clientKey));
  assert.deepEqual(results.slice(0, 10), Array(10).fill("true"));
  assert.equal(results[10], "false");
  assert.equal(attempts(clientKey), 11);
});

test("real PostgreSQL resets an expired minute window to one attempt", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  const clientKey = key(3);
  assert.equal(consume(clientKey), "true");
  runPsql(`update public.invitation_rsvp_rate_limits set window_started_at = pg_catalog.now() - interval '61 seconds', attempts = 9 where client_key = '${clientKey}'`);
  assert.equal(consume(clientKey), "true");
  assert.equal(attempts(clientKey), 1);
});

test("real PostgreSQL serializes simultaneous first requests and preserves the ten-request limit", async (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  const clientKey = key(4);
  const calls = await Promise.all(Array.from({ length: 20 }, () => execFileAsync(postgres.psql, [
    "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", postgres.socket,
    "-p", String(postgres.port), "-U", "postgres", "-d", "postgres", "-c",
    `select public.consume_invitation_rsvp_rate_limit('${clientKey}')::text`,
  ], { encoding: "utf8" })));
  assert.equal(calls.filter(({ stdout }) => stdout.trim() === "true").length, 10);
  assert.equal(attempts(clientKey), 11);
});

test("rate-limit RPC remains a service-role-only security definer with an empty search_path", (t) => {
  if (!postgres) return t.skip("PostgreSQL server tools are unavailable.");
  const result = runPsql(`select p.prosecdef::text || '|' || p.proconfig[1] || '|' ||
      has_function_privilege('service_role', p.oid, 'execute')::text || '|' ||
      has_function_privilege('anon', p.oid, 'execute')::text
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'consume_invitation_rsvp_rate_limit'`);
  assert.equal(result, 'true|search_path=""|true|false');
});
