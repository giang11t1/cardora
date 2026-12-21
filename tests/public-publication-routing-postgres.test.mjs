import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  invitation: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  publicationA: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  publicationB: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  legacy: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  expired: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  unpaid: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  unpublished: "12121212-1212-4212-8212-121212121212",
  paymentA: "13131313-1313-4313-8313-131313131313",
  paymentB: "14141414-1414-4414-8414-141414141414",
  paymentLegacy: "15151515-1515-4515-8515-151515151515",
  paymentExpired: "16161616-1616-4616-8616-161616161616",
};
const assetA = `${ids.owner}/${ids.invitation}/21212121-2121-4212-8212-212121212121.jpg`;
const assetB = `${ids.owner}/${ids.invitation}/22222222-2222-4222-8222-222222222222.png`;
const assetLegacy = `${ids.owner}/${ids.invitation}/23232323-2323-4323-8323-232323232323.webp`;
const snapshot = (name, image, bilingual = false) => ({
  version: 1,
  title: name,
  ...(bilingual ? { bilingual: true } : {}),
  content: { wedding: { couple: { bride: { name }, groom: { name: `Groom ${name}` } }, image: `storage://${image}` } },
  theme_configuration: { palette: name },
});
const json = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
let pg;
const sql = (query) => execFileSync(pg.psql, ["-X", "-qAt", "-v", "ON_ERROR_STOP=1",
  "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query],
{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join("/tmp", "cardora-public-routing-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  pg = { dir, socket, port: 56000 + process.pid % 8000, ctl: join(bindir, "pg_ctl"), psql: join(bindir, "psql") };
  execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
  try {
    execFileSync(pg.ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${pg.port} -c listen_addresses=''`, "-w", "start"], { stdio: "pipe" });
  } catch (error) {
    const log = readFileSync(join(dir, "log"), "utf8");
    throw new Error(`${error.message}\n${log}`, { cause: error });
  }
  pg.started = true;
  sql(`
    create role anon; create role authenticated;
    create table public.invitation_publications(
      id uuid primary key, invitation_id uuid not null, owner_id uuid not null, slug text not null unique,
      template_id text not null, published_snapshot jsonb not null, asset_paths text[] not null,
      status text not null, legacy boolean not null, expires_at timestamptz);
    create table public.invitation_publication_entitlements(
      publication_id uuid, invitation_id uuid not null, owner_id uuid not null, source text not null,
      package_id text not null, status text not null, expires_at timestamptz);
    create table public.payment_orders(
      id uuid primary key, publication_id uuid, invitation_id uuid not null, user_id uuid not null,
      wedding_slug text not null, plan_key text not null, status text not null,
      fulfillment_status text not null, paid_at timestamptz, fulfilled_at timestamptz);
    create function public.paid_entitlement_unexpired(entitlement_status text, expiration timestamptz, checked_at timestamptz)
      returns boolean language sql immutable as $$ select entitlement_status='active' and expiration>checked_at $$;
    create function public.invitation_paid_access(target_id uuid, target_owner uuid)
      returns boolean language sql volatile as $$
        select not exists(select 1 from public.invitation_publication_entitlements e
          where e.invitation_id=target_id and e.owner_id=target_owner and e.source='payment' and e.publication_id is null)
        or exists(select 1 from public.invitation_publication_entitlements e
          where e.invitation_id=target_id and e.owner_id=target_owner and e.source='payment' and e.publication_id is null
            and public.paid_entitlement_unexpired(e.status,e.expires_at,clock_timestamp()))
      $$;
    create function public.publication_paid_access(target_publication uuid, target_owner uuid)
      returns boolean language sql volatile as $$
        select exists(select 1 from public.invitation_publication_entitlements e
          where e.publication_id=target_publication and e.owner_id=target_owner and e.source='payment'
            and public.paid_entitlement_unexpired(e.status,e.expires_at,clock_timestamp()))
      $$;
  `);
  sql(readFileSync(new URL("../supabase/migrations/20261221120000_public_publication_routing.sql", import.meta.url), "utf8"));
  sql(`
    insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,
      asset_paths,status,legacy,expires_at) values
      ('${ids.publicationA}','${ids.invitation}','${ids.owner}','routing-a','hy-su',${json(snapshot("Bride A", assetA))},
        array['${assetA}'],'published',false,clock_timestamp()+interval '60 days'),
      ('${ids.publicationB}','${ids.invitation}','${ids.owner}','routing-b','the-eternity',${json(snapshot("Bride B", assetB, true))},
        array['${assetB}'],'published',false,clock_timestamp()+interval '90 days'),
      ('${ids.legacy}','${ids.invitation}','${ids.owner}','routing-legacy','hy-su',${json(snapshot("Legacy Bride", assetLegacy))},
        array['${assetLegacy}'],'published',true,clock_timestamp()+interval '30 days'),
      ('${ids.expired}','${ids.invitation}','${ids.owner}','routing-expired','hy-su',${json(snapshot("Expired", assetA))},
        array['${assetA}'],'published',false,clock_timestamp()-interval '1 second'),
      ('${ids.unpaid}','${ids.invitation}','${ids.owner}','routing-unpaid','hy-su',${json(snapshot("Unpaid", assetA))},
        array['${assetA}'],'published',false,clock_timestamp()+interval '30 days'),
      ('${ids.unpublished}','${ids.invitation}','${ids.owner}','routing-hidden','hy-su',${json(snapshot("Hidden", assetA))},
        array['${assetA}'],'unpublished',false,clock_timestamp()+interval '30 days');
    insert into public.invitation_publication_entitlements(publication_id,invitation_id,owner_id,source,package_id,status,expires_at)
      values
      ('${ids.publicationA}','${ids.invitation}','${ids.owner}','payment','premium','active',clock_timestamp()+interval '60 days'),
      ('${ids.publicationB}','${ids.invitation}','${ids.owner}','payment','luxury','active',clock_timestamp()+interval '90 days'),
      (null,'${ids.invitation}','${ids.owner}','payment','premium','active',clock_timestamp()+interval '30 days'),
      ('${ids.expired}','${ids.invitation}','${ids.owner}','payment','basic','expired',clock_timestamp()-interval '1 second'),
      ('${ids.unpaid}','${ids.invitation}','${ids.owner}','payment','basic','active',clock_timestamp()+interval '30 days');
    insert into public.payment_orders(id,publication_id,invitation_id,user_id,wedding_slug,plan_key,status,
      fulfillment_status,paid_at,fulfilled_at) values
      ('${ids.paymentA}','${ids.publicationA}','${ids.invitation}','${ids.owner}','routing-a','premium','paid','completed',now(),now()),
      ('${ids.paymentB}','${ids.publicationB}','${ids.invitation}','${ids.owner}','routing-b','luxury','paid','completed',now(),now()),
      ('${ids.paymentLegacy}',null,'${ids.invitation}','${ids.owner}','routing-legacy','premium','paid','completed',now(),now()),
      ('${ids.paymentExpired}','${ids.expired}','${ids.invitation}','${ids.owner}','routing-expired','basic','paid','completed',now(),now());
  `);
});

after(() => {
  if (!pg) return;
  if (pg.started) execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("public slug resolution returns each paid publication snapshot and preserves explicit legacy access", () => {
  const results = JSON.parse(sql(`set role anon;
    select json_agg(json_build_object(
      'slug',slug,'result',public.get_published_invitation(slug)
    ) order by slug) from (values ('routing-a'),('routing-b'),('routing-legacy')) slugs(slug);`));
  assert.equal(results.length, 3);
  const a = results.find((result) => result.slug === "routing-a").result;
  const b = results.find((result) => result.slug === "routing-b").result;
  const legacy = results.find((result) => result.slug === "routing-legacy").result;
  assert.equal(a.publication_id, ids.publicationA);
  assert.equal(a.template_id, "hy-su");
  assert.equal(a.snapshot.content.wedding.couple.bride.name, "Bride A");
  assert.equal(a.bilingual, false);
  assert.equal(b.publication_id, ids.publicationB);
  assert.equal(b.template_id, "the-eternity");
  assert.equal(b.snapshot.content.wedding.couple.bride.name, "Bride B");
  assert.equal(b.bilingual, true);
  assert.equal(legacy.publication_id, ids.legacy);
  assert.equal(legacy.legacy, true);
  for (const result of [a, b, legacy]) {
    assert.equal("owner_id" in result, false);
    assert.equal("asset_paths" in result, false);
    assert.equal("payment_order_id" in result, false);
  }
});

test("expired, unpaid, unpublished, nonexistent, and sibling publication assets stay isolated", () => {
  assert.equal(sql(`set role anon; select public.get_published_invitation('routing-expired')->>'status'`), "expired");
  assert.equal(sql(`set role anon; select public.get_published_invitation('routing-unpaid') is null`), "t");
  assert.equal(sql(`set role anon; select public.get_published_invitation('routing-hidden') is null`), "t");
  assert.equal(sql(`set role anon; select public.get_published_invitation('no-such-wedding') is null`), "t");
  assert.equal(sql(`set role anon; select public.is_publication_public_asset('${ids.publicationA}','${assetA}')`), "t");
  assert.equal(sql(`set role anon; select public.is_publication_public_asset('${ids.publicationA}','${assetB}')`), "f");
  assert.equal(sql(`set role anon; select public.is_publication_public_asset('${ids.publicationA}','${assetLegacy}')`), "f");
  assert.equal(sql(`set role anon; select public.is_publication_public_asset('${ids.expired}','${assetA}')`), "f");
  assert.equal(sql(`set role anon; select public.is_publication_public_asset('${ids.unpaid}','${assetA}')`), "f");
  assert.equal(sql(`set role anon; select public.is_publication_public_asset('${ids.legacy}','${assetLegacy}')`), "t");
});
