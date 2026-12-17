import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("music migration keeps unverified tracks inactive and denies direct anonymous access", (t) => {
  let bin;
  try { bin = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim(); }
  catch { return t.skip("PostgreSQL tools unavailable"); }
  const dir = mkdtempSync(join(tmpdir(), "cardora-music-pg-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  const port = 54000 + process.pid % 10000;
  const ctl = join(bin, "pg_ctl");
  const psql = join(bin, "psql");
  const base = ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", "postgres", "-d", "postgres"];
  let started = false;
  const sql = (query) => execFileSync(psql, [...base, "-c", query], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    execFileSync(join(bin, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    started = true;
    sql(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
    execFileSync(psql, [...base, "-f", new URL("../supabase/migrations/20261217100000_admin_music_library.sql", import.meta.url).pathname], { stdio: "pipe" });
    assert.equal(sql("select count(*) from public.music_library_tracks where not active"), "7");
    assert.equal(sql("select count(*) from public.music_library_tracks where active and rights_confirmed_at is not null"), "1");
    assert.equal(sql("select public from storage.buckets where id='music-library'"), "f");
    assert.throws(() => sql("set role anon; select * from public.music_library_tracks"));
    assert.throws(() => sql("set role authenticated; update public.music_library_tracks set active=true"));
    assert.throws(() => sql("set role service_role; update public.music_library_tracks set active=true where id='demo:love-paradise'"));
  } finally {
    if (started) execFileSync(ctl, ["-D", join(dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
  }
});
