import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const admin = "11111111-1111-4111-8111-111111111111";
const customer = "22222222-2222-4222-8222-222222222222";
let pg;
function sql(query) {
  return execFileSync(pg.psql, ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-admin-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  const port = 54000 + process.pid % 10000;
  const ctl = join(bindir, "pg_ctl");
  try {
    execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    pg = { dir, socket, port, ctl, psql: join(bindir, "psql") };
    sql(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      insert into auth.users values ('${admin}'), ('${customer}');`);
    execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", "postgres", "-d", "postgres", "-f", new URL("../supabase/migrations/20261214150000_admin_authorization.sql", import.meta.url).pathname], { stdio: "pipe" });
    sql(`insert into public.cardora_admins(user_id) values ('${admin}')`);
  } catch (error) {
    if (pg) execFileSync(ctl, ["-D", join(dir, "data"), "-m", "immediate", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
});
after(() => {
  if (!pg) return;
  execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("authenticated role lookup uses only authenticated identity and reflects revocation", () => {
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${admin}'; select public.is_cardora_admin()`), "t");
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${customer}'; select public.is_cardora_admin()`), "f");
  sql(`delete from public.cardora_admins where user_id='${admin}'`);
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${admin}'; select public.is_cardora_admin()`), "f");
  sql(`insert into public.cardora_admins values ('${admin}', now())`);
});

test("customers, admins, anonymous and service roles cannot read or modify role records", () => {
  for (const role of ["anon", "authenticated", "service_role"]) {
    for (const command of ["select * from public.cardora_admins", `insert into public.cardora_admins(user_id) values ('${customer}')`, `delete from public.cardora_admins where user_id='${admin}'`, `update public.cardora_admins set user_id='${customer}'`]) {
      assert.throws(() => sql(`set role ${role}; ${command}`));
    }
  }
  assert.throws(() => sql("set role anon; select public.is_cardora_admin()"));
});
