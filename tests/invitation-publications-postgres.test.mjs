import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const snapshot = {
  version: 1, title: "Wedding", theme_configuration: { color: "red" },
  content: { wedding: { couple: { bride: { name: "Bride" }, groom: { name: "Groom" } } } },
};
const json = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
let pg;
const sql = (query) => execFileSync(pg.psql, ["-X", "-qAt", "-v", "ON_ERROR_STOP=1",
  "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query],
{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-publications-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  pg = { dir, socket, port: 54000 + process.pid % 10000, ctl: join(bindir, "pg_ctl"), psql: join(bindir, "psql") };
  execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
  execFileSync(pg.ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${pg.port} -c listen_addresses=''`, "-w", "start"], { stdio: "pipe" });
  pg.started = true;
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table public.invitations(id uuid primary key,owner_id uuid not null,template_id text not null,
      published_template_id text,wedding_slug text,status text,published_at timestamptz,published_snapshot jsonb,
      updated_at timestamptz default now(),unique(id,owner_id));
    create table public.invitation_publication_entitlements(owner_id uuid,invitation_id uuid,source text,
      expires_at timestamptz,status text,package_id text);
    create table public.payment_orders(id uuid primary key,invitation_id uuid,user_id uuid,wedding_slug text);
    create table public.invitation_rsvps(id uuid primary key,invitation_id uuid,submitted_at timestamptz default now());
    create table public.invitation_published_assets(owner_id uuid,invitation_id uuid,object_name text);
    create function public.lock_wedding_slug(candidate text) returns void language sql as $$
      select pg_advisory_xact_lock(hashtextextended('cardora:wedding-slug:' || candidate,0)) $$;
    create function public.snapshot_storage_paths(snapshot jsonb) returns setof text language sql as $$ select null::text where false $$;
    insert into public.invitations values ('${invitation}','${owner}','hy-su','hy-su','old-wedding','published',
      '2026-01-01',${json(snapshot)},'2026-01-02');
    insert into public.invitation_publication_entitlements values ('${owner}','${invitation}','payment','2030-01-01','active','premium');
    insert into public.payment_orders values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','${invitation}','${owner}','old-wedding');
    insert into public.invitation_rsvps(id,invitation_id) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','${invitation}');
    insert into public.invitation_published_assets values ('${owner}','${invitation}','legacy-asset');`);
  sql(readFileSync(new URL("../supabase/migrations/20261219100000_invitation_publications.sql", import.meta.url), "utf8"));
});

after(() => {
  if (!pg) return;
  if (pg.started) execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("backfills the legacy publication, payment, entitlement and RSVP without changing legacy data", () => {
  const data = JSON.parse(sql(`select json_build_object('slug',p.slug,'snapshot',p.published_snapshot,
    'expiry',p.expires_at,'assets',p.asset_paths,'entitlement',e.publication_id,'order',o.publication_id,
    'rsvp',r.publication_id,'id',p.id,'legacySlug',i.wedding_slug,'legacySnapshot',i.published_snapshot)
    from public.invitation_publications p join public.invitations i on i.id=p.invitation_id
    join public.invitation_publication_entitlements e on e.invitation_id=i.id
    join public.payment_orders o on o.invitation_id=i.id join public.invitation_rsvps r on r.invitation_id=i.id`));
  assert.equal(data.slug, "old-wedding");
  assert.deepEqual(data.snapshot, snapshot);
  assert.deepEqual(data.legacySnapshot, snapshot);
  assert.equal(data.legacySlug, "old-wedding");
  assert.equal(data.expiry.slice(0, 10), "2030-01-01");
  assert.deepEqual(data.assets, ["legacy-asset"]);
  assert.equal(data.entitlement, data.id);
  assert.equal(data.order, data.id);
  assert.equal(data.rsvp, data.id);
});

test("publication rows are isolated and direct client writes are denied", () => {
  const second = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  sql(`insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,
    theme_configuration,status,published_at)
    values ('${second}','${invitation}','${owner}','new-wedding','hy-su',${json({ ...snapshot, title: "Second" })},'{}','published',now())`);
  assert.equal(sql(`select count(*) from public.invitation_publications where invitation_id='${invitation}'`), "2");
  sql(`update public.invitation_publications set published_snapshot=jsonb_set(published_snapshot,'{title}','"Updated"')
    where id='${second}'`);
  assert.equal(sql("select published_snapshot->>'title' from public.invitation_publications where slug='old-wedding'"), "Wedding");
  assert.throws(() => sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values ('${invitation}','${owner}','old-wedding','hy-su','{}','{}','published',now())`));
  assert.throws(() => sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values ('${invitation}','${other}','wrong-owner','hy-su','{}','{}','published',now())`));
  assert.throws(() => sql(`set role authenticated; update public.invitation_publications set slug='stolen' where id='${second}'`));
  assert.throws(() => sql(`set role authenticated; insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values ('${invitation}','${owner}','unpaid','hy-su','{}','{}','published',now())`));
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${other}'; select count(*) from public.invitation_publications`), "0");
  assert.equal(sql(`set role authenticated; set request.jwt.claim.sub='${owner}'; select count(*) from public.invitation_publications`), "2");
});

test("legacy republication and RSVP writes synchronize only the legacy row", () => {
  const updated = { ...snapshot, title: "Legacy update" };
  sql(`update public.invitations set published_snapshot=${json(updated)} where id='${invitation}'`);
  assert.equal(sql("select published_snapshot->>'title' from public.invitation_publications where slug='old-wedding'"), "Legacy update");
  assert.equal(sql("select published_snapshot->>'title' from public.invitation_publications where slug='new-wedding'"), "Updated");
  sql(`insert into public.invitation_rsvps(id,invitation_id)
    values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','${invitation}');
    update public.invitation_publication_entitlements set expires_at='2031-01-01' where invitation_id='${invitation}'`);
  assert.equal(sql(`select count(*) from public.invitation_rsvps r join public.invitation_publications p on p.id=r.publication_id
    where r.invitation_id='${invitation}' and p.legacy`), "2");
  assert.equal(sql("select expires_at::date from public.invitation_publications where slug='old-wedding'"), "2031-01-01");
  assert.throws(() => sql(`update public.invitations set wedding_slug='new-wedding' where id='${invitation}'`));
  assert.equal(sql(`select wedding_slug from public.invitations where id='${invitation}'`), "old-wedding");
});

test("legacy first publication links records created before publication", () => {
  const draft = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  sql(`insert into public.invitations(id,owner_id,template_id,status) values ('${draft}','${owner}','hy-su','draft');
    insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,status,package_id,expires_at)
      values ('${owner}','${draft}','payment','active','basic','2030-01-01');
    insert into public.payment_orders values ('eeeeeeee-1111-4111-8111-111111111111','${draft}','${owner}','first-wedding',null);
    update public.invitations set status='published',wedding_slug='first-wedding',
      published_at=now(),published_snapshot=${json(snapshot)} where id='${draft}'`);
  assert.equal(sql(`select count(*) from public.invitation_publications p
    join public.invitation_publication_entitlements e on e.publication_id=p.id
    join public.payment_orders o on o.publication_id=p.id where p.invitation_id='${draft}'`), "1");
  assert.throws(() => sql(`insert into public.invitation_rsvps(id,invitation_id,publication_id)
    select 'ffffffff-1111-4111-8111-111111111111','${draft}',id
    from public.invitation_publications where slug='old-wedding'`));
});
