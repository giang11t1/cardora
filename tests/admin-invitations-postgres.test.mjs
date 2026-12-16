import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("listing migration grants only the required additional invitation columns", () => {
  const bin = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-invitations-"));
  const socket = join(dir, "s"), data = join(dir, "data"), port = 54000 + process.pid % 10000;
  const ctl = join(bin, "pg_ctl"), psql = join(bin, "psql");
  let started = false;
  const args = ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", "postgres", "-d", "postgres"];
  try {
    mkdirSync(socket);
    execFileSync(join(bin, "initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(ctl, ["-D", data, "-l", join(dir, "log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    started = true;
    execFileSync(psql, [...args, "-c", "create role service_role; create table public.invitations (template_id text, created_at timestamptz, wedding_slug text, content jsonb, published_snapshot jsonb);"], { stdio: "pipe" });
    execFileSync(psql, [...args, "-f", new URL("../supabase/migrations/20261214190000_admin_invitation_listing.sql", import.meta.url).pathname], { stdio: "pipe" });
    const result = execFileSync(psql, [...args, "-c", "select has_column_privilege('service_role','public.invitations',column_name,'select') from information_schema.columns where table_schema='public' and table_name='invitations' order by ordinal_position"], { encoding: "utf8" }).trim();
    assert.equal(result, "t\nt\nt\nf\nf");
  } finally {
    if (started) execFileSync(ctl, ["-D", data, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
  }
});
