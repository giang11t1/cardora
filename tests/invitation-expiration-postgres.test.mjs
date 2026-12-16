import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const owner = "11111111-1111-4111-8111-111111111111";
const active = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const expired = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const legacy = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const asset = `${owner}/${expired}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
const activeAsset = `${owner}/${active}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
const legacyAsset = `${owner}/${legacy}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
let pg;
function sql(query) {
  return execFileSync(pg.psql, ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port),
    "-U", "postgres", "-d", "postgres", "-c", query], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-expiry-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  const port = 54000 + process.pid % 10000;
  const ctl = join(bindir, "pg_ctl");
  try {
    execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
    execFileSync(ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${port} -c listen_addresses=''`, "-w", "start"], { stdio: "ignore" });
    pg = { dir, socket, port, ctl, psql: join(bindir, "psql") };
    sql(`create role anon; create role authenticated; create role service_role;
      create schema auth; create schema storage;
      create function auth.role() returns text language sql as $$ select current_setting('role') $$;
      create table public.invitations (id uuid primary key, owner_id uuid, template_id text, wedding_slug text,
        status text, published_at timestamptz, published_snapshot jsonb, content jsonb);
      create table public.invitation_publication_entitlements (owner_id uuid, invitation_id uuid, source text, status text, expires_at timestamptz);
      create table public.invitation_published_assets (owner_id uuid, invitation_id uuid, object_name text);
      create table public.invitation_rsvps (invitation_id uuid, full_name text, attending boolean, attendee_count integer,
        guest_side text, submission_key text, unique(invitation_id, submission_key));
      create table public.payment_orders (id uuid, invitation_id uuid, status text);
      create table storage.objects (name text);
      create function public.get_published_invitation(text) returns jsonb language sql as $$ select null::jsonb $$;
      create function public.is_published_invitation_asset(text) returns boolean language sql as $$ select false $$;
      grant select,update on public.invitations to authenticated;
      alter table public.invitations enable row level security;
      create policy owners on public.invitations to authenticated using (owner_id = '${owner}') with check (owner_id = '${owner}');
      insert into public.invitations select id::uuid, '${owner}', 'hy-su', slug, 'published', now(),
        '{"content":{"wedding":{"rsvp":{"enabled":true,"maxGuests":2}}},"secret":"protected"}', '{"draft":"original"}'
        from (values ('${active}','active'), ('${expired}','expired'), ('${legacy}','legacy')) x(id,slug);
      insert into public.invitation_publication_entitlements values
        ('${owner}','${active}','payment','active',clock_timestamp()+interval '1 day'),
        ('${owner}','${expired}','payment','active',clock_timestamp()-interval '1 second');
      insert into public.invitation_published_assets values ('${owner}','${expired}','${asset}'),
        ('${owner}','${active}','${activeAsset}'), ('${owner}','${legacy}','${legacyAsset}');
      insert into public.payment_orders values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','${expired}','paid');`);
    const previous = readFileSync(new URL("../supabase/migrations/20261209080000_publishing_rsvp_postgres_compat.sql", import.meta.url), "utf8");
    const start = previous.indexOf("create or replace function public.submit_public_wedding_rsvp(");
    const end = previous.indexOf("revoke all on function public.submit_public_wedding_rsvp", start);
    assert.ok(start >= 0 && end > start);
    sql(previous.slice(start, end));
    execFileSync(pg.psql, ["-X", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", String(port), "-U", "postgres", "-d", "postgres",
      "-f", new URL("../supabase/migrations/20261214120000_paid_invitation_expiration.sql", import.meta.url).pathname], { stdio: "pipe" });
    sql("grant execute on function public.get_published_invitation(text), public.is_published_invitation_asset(text) to anon, authenticated");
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

test("active and legacy publications remain visible; expired lookup reveals no content or assets", () => {
  assert.equal(sql("set role anon; select public.get_published_invitation('active')->'snapshot'->>'secret'"), "protected");
  assert.equal(sql("set role anon; select public.get_published_invitation('legacy')->'snapshot'->>'secret'"), "protected");
  assert.equal(sql("set role anon; select public.get_published_invitation('expired')"), '{"status": "expired"}');
  assert.equal(sql(`set role anon; select public.is_published_invitation_asset('${activeAsset}'), public.is_published_invitation_asset('${legacyAsset}')`), "t|t");
  assert.equal(sql(`set role anon; select public.is_published_invitation_asset('${asset}')`), "f");
});

test("RSVP is accepted for active and legacy, but rejected for expired", () => {
  const submit = (slug, id) => `set role service_role; select public.submit_public_wedding_rsvp('${slug}','Guest',true,1,'both','${id}')`;
  sql(submit("active", "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa"));
  sql(submit("legacy", "22222222-aaaa-4aaa-8aaa-aaaaaaaaaaaa"));
  assert.throws(() => sql(submit("expired", "33333333-aaaa-4aaa-8aaa-aaaaaaaaaaaa")));
  assert.equal(sql(`select count(*) from public.invitation_rsvps where invitation_id='${expired}'`), "0");
});

test("at the exact expiration instant access is denied", () => {
  assert.equal(sql(`select public.paid_entitlement_unexpired('active','2026-01-01 00:00:00+00','2025-12-31 23:59:59.999999+00'),
    public.paid_entitlement_unexpired('active','2026-01-01 00:00:00+00','2026-01-01 00:00:00+00')`), "t|f");
  assert.equal(sql(`update public.invitation_publication_entitlements set expires_at=clock_timestamp()
    where invitation_id='${active}'; select public.invitation_paid_access('${active}','${owner}')`), "f");
});

test("owner edits and expiration checks preserve snapshot, slug, payment and entitlement records", () => {
  sql(`set role authenticated; update public.invitations set content='{"draft":"edited"}' where id='${expired}'`);
  assert.equal(sql(`select (content->>'draft') || '|' || wedding_slug || '|' || (published_snapshot->>'secret')
    from public.invitations where id='${expired}'`), "edited|expired|protected");
  assert.equal(sql(`select count(*) from public.payment_orders where invitation_id='${expired}' and status='paid'`), "1");
  assert.equal(sql(`select count(*) from public.invitation_publication_entitlements where invitation_id='${expired}' and status='active'`), "1");
});
