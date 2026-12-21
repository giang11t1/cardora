import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const owner = "11111111-1111-4111-8111-111111111111";
const stranger = "22222222-2222-4222-8222-222222222222";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let pg;
const args = (query) => ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query];
const sql = (query) => execFileSync(pg.psql, args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const snapshot = (bride = "Original", groom = "Original groom") => ({
  version: 1, title: "Wedding", theme_configuration: {},
  content: { version: 1, artwork: null, draft: { brideName: bride, groomName: groom }, images: {},
    wedding: { id, couple: { bride: { name: bride, fullName: bride, introduction: "", photo: "/bride.jpg" },
      groom: { name: groom, fullName: groom, introduction: "", photo: "/groom.jpg" },
      headline: "Wedding", date: "2027-01-01", heroImage: "/hero.jpg", closingMessage: "Thanks" },
    events: [], loveStory: [], gallery: [], theme: {}, music: {}, rsvp: { enabled: true, maxGuests: 2, deadline: "" },
    guestbook: { enabled: false, entries: [] }, gift: { enabled: false }, sections: { rsvp: true, guestbook: false } } },
});
const literal = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const revision = () => JSON.parse(sql(`select json_build_object('updated',updated_at,'draft',draft_revision) from public.invitations where id='${id}'`));
function republish(slug, content = snapshot("New bride", "New groom"), expected = revision(), user = owner, paths = []) {
  return `set role service_role; select public.republish_wedding_invitation('${id}','${user}','${slug}',${literal(content)},
    array[${paths.map((path) => `'${path}'`).join(",")}]::text[],'${expected.updated}','${expected.draft}','premium')`;
}

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "cardora-republish-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  pg = { dir, socket, port: 54000 + process.pid % 10000, ctl: join(bindir, "pg_ctl"), psql: join(bindir, "psql") };
  execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
  execFileSync(pg.ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${pg.port} -c listen_addresses=''`, "-w", "start"], { stdio: "pipe" });
  pg.started = true;
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    grant usage on schema storage to authenticated;
    create function auth.role() returns text language sql as $$ select current_setting('role') $$;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table public.invitations(id uuid primary key, owner_id uuid not null, template_id text, title text,
      content jsonb, theme_configuration jsonb, updated_at timestamptz not null default now(),
      wedding_slug text unique, status text not null default 'draft', published_at timestamptz, published_snapshot jsonb, unique(id,owner_id));
    create table public.invitation_publication_entitlements(owner_id uuid, invitation_id uuid, source text, status text,
      package_id text, expires_at timestamptz, created_at timestamptz default now(), unique(owner_id,invitation_id,source));
    create table public.payment_orders(id uuid primary key, invitation_id uuid, user_id uuid, plan_key text, status text,
      fulfillment_status text, fulfilled_at timestamptz, wedding_slug text, paid_at timestamptz, amount integer);
    create table public.payment_preparations(invitation_id uuid,user_id uuid,payment_order_id uuid,status text,
      wedding_slug text,expires_at timestamptz,content_snapshot jsonb);
    create table public.invitation_published_assets(owner_id uuid, invitation_id uuid, object_name text);
    create table public.invitation_rsvps(invitation_id uuid, full_name text);
    create table public.guestbook_entries(invitation_id uuid,message text);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    create policy owner_storage on storage.objects to authenticated using (true) with check (true);
    grant all on storage.objects to authenticated;
    create function public.lock_wedding_slug(candidate text) returns void language sql as $$
      select pg_advisory_xact_lock(hashtextextended('cardora:wedding-slug:' || candidate,0)) $$;
    create function public.snapshot_storage_paths(document jsonb) returns setof text language plpgsql as $$
      declare child jsonb; begin
      if jsonb_typeof(document)='string' then
        if left(document #>> '{}',10)='storage://' then return next substr(document #>> '{}',11); end if;
      elsif jsonb_typeof(document)='array' then
        for child in select value from jsonb_array_elements(document) loop return query select * from public.snapshot_storage_paths(child); end loop;
      elsif jsonb_typeof(document)='object' then
        for child in select value from jsonb_each(document) loop return query select * from public.snapshot_storage_paths(child); end loop;
      end if; end $$;
    create function public.update_invitation_time() returns trigger language plpgsql as $$
      begin new.updated_at=now(); return new; end $$;
    create trigger invitations_set_updated_at before update on public.invitations for each row execute function public.update_invitation_time();`);
  const compatibility = readFileSync(new URL("../supabase/migrations/20261209080000_publishing_rsvp_postgres_compat.sql", import.meta.url), "utf8");
  sql(compatibility.slice(0, compatibility.indexOf("-- The earlier rate-limit")));
  const expiry = readFileSync(new URL("../supabase/migrations/20261214120000_paid_invitation_expiration.sql", import.meta.url), "utf8");
  sql(expiry.slice(0, expiry.indexOf("-- Public storage signing")));
  sql(`insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration,updated_at,status,published_at,published_snapshot,wedding_slug)
    values ('eeeeeeee-1111-4111-8111-111111111111','${owner}','hy-su','Legacy','{}','{}','2026-01-01','published','2026-01-01',${literal(snapshot())},'legacy-wedding');
    insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,status,package_id,expires_at)
      values ('${owner}','eeeeeeee-1111-4111-8111-111111111111','payment','active','premium',now()+interval '365 days');
    insert into public.payment_orders values ('eeeeeeee-2222-4222-8222-222222222222','eeeeeeee-1111-4111-8111-111111111111','${owner}','premium','paid',
      'completed',now(),'legacy-wedding',now(),199000)`);
  sql(readFileSync(new URL("../supabase/migrations/20261217090000_invitation_republication.sql", import.meta.url), "utf8"));
  sql(readFileSync(new URL("../supabase/migrations/20261217103000_invitation_draft_revision_consistency.sql", import.meta.url), "utf8"));
  sql(readFileSync(new URL("../supabase/migrations/20261218100000_bilingual_invitation_entitlement.sql", import.meta.url), "utf8"));
  sql(`grant execute on function public.get_published_invitation(text) to anon;
    insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration) values
      ('${id}','${owner}','hy-su','Wedding','{"private":"draft"}','{}'),
      ('${other}','${stranger}','hy-su','Other','{}','{}');
    insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,status,package_id,expires_at) values
      ('${owner}','${id}','payment','active','premium',now()+interval '365 days');
    insert into public.payment_orders values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','${id}','${owner}','premium','paid',
      'completed',now(),'old-wedding',now(),199000);
    insert into public.invitation_rsvps values ('${id}','Existing guest');
    insert into public.guestbook_entries values ('${id}','Existing message');
    set role service_role; select public.publish_wedding_invitation('${id}','${owner}','old-wedding',${literal(snapshot())},array[]::text[]);`);
});

test("public bilingual capability requires an active fulfilled Luxury payment", () => {
  const capability = () => sql("set role anon; select public.get_published_invitation('old-wedding')->>'bilingual'");
  assert.equal(capability(), "false");
  try {
    sql(`update public.invitation_publication_entitlements set package_id='luxury' where invitation_id='${id}'`);
    assert.equal(capability(), "false");
    sql(`update public.payment_orders set plan_key='luxury' where invitation_id='${id}'`);
    assert.equal(capability(), "true");
    sql(`update public.payment_orders set fulfillment_status='pending' where invitation_id='${id}'`);
    assert.equal(capability(), "false");
    sql(`update public.payment_orders set fulfillment_status='completed' where invitation_id='${id}';
      update public.invitation_publication_entitlements set expires_at=now()-interval '1 second' where invitation_id='${id}'`);
    assert.equal(sql("set role anon; select public.get_published_invitation('old-wedding')->>'status'"), "expired");
  } finally {
    sql(`update public.invitation_publication_entitlements set package_id='premium',expires_at=now()+interval '365 days' where invitation_id='${id}';
      update public.payment_orders set plan_key='premium',fulfillment_status='completed' where invitation_id='${id}'`);
  }
});
after(() => {
  if (!pg) return;
  if (pg.started) execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("migration metadata backfill advances updated_at but legacy draft CAS still saves safely", () => {
  const legacyId = "eeeeeeee-1111-4111-8111-111111111111";
  assert.equal(sql(`select updated_at>draft_revision and draft_revision='2026-01-01' from public.invitations where id='${legacyId}'`), "t");
  assert.equal(sql(`with saved as (update public.invitations set title='Legacy update'
    where id='${legacyId}' and owner_id='${owner}' and draft_revision='2026-01-01' returning draft_revision,updated_at)
    select count(*) from saved`), "1");
  assert.equal(sql(`with saved as (update public.invitations set title='Stale overwrite'
    where id='${legacyId}' and owner_id='${owner}' and draft_revision='2026-01-01' returning id) select count(*) from saved`), "0");
  assert.equal(sql(`select title from public.invitations where id='${legacyId}'`), "Legacy update");
  const entitlement = sql(`select row_to_json(e) from public.invitation_publication_entitlements e where invitation_id='${legacyId}'`);
  const expected = JSON.parse(sql(`select json_build_object('updated',updated_at,'draft',draft_revision) from public.invitations where id='${legacyId}'`));
  sql(republish("legacy-wedding", snapshot("Legacy latest"), expected).replaceAll(id, legacyId));
  assert.equal(sql(`set role anon; select public.get_published_invitation('legacy-wedding')#>>'{snapshot,content,wedding,couple,bride,name}'`), "Legacy latest");
  assert.equal(sql(`select row_to_json(e) from public.invitation_publication_entitlements e where invitation_id='${legacyId}'`), entitlement);
});
test("two content saves in one transaction get distinct draft revisions while metadata does not", () => {
  assert.equal(sql(`begin;
    create temporary table before_revision as select draft_revision from public.invitations where id='${id}';
    update public.invitations set title='First revision' where id='${id}';
    create temporary table first_revision as select draft_revision from public.invitations where id='${id}';
    update public.invitations set title='Second revision' where id='${id}';
    select i.draft_revision>f.draft_revision and f.draft_revision>b.draft_revision
      from public.invitations i,first_revision f,before_revision b where i.id='${id}';
    rollback;`), "t");
});
test("initial paid publication records the public revision and exposes only the snapshot", () => {
  assert.equal(sql(`select draft_revision=published_revision from public.invitations where id='${id}'`), "t");
  assert.equal(sql(`set role anon; select public.get_published_invitation('old-wedding')#>>'{snapshot,content,wedding,couple,bride,name}'`), "Original");
  assert.equal(sql(`set role anon; select public.get_published_invitation('old-wedding')#>>'{snapshot,content,private}'`), "");
});
test("initial payment snapshots retain their original revision when a newer draft exists", () => {
  const initialId = "cccccccc-1111-4111-8111-111111111111";
  const initialOrder = "dddddddd-1111-4111-8111-111111111111";
  sql(`insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration) values
    ('${initialId}','${owner}','hy-su','Initial','{}','{}');
    insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,status,package_id,expires_at)
      values ('${owner}','${initialId}','payment','active','premium',now()+interval '1 day');
    insert into public.payment_orders values ('${initialOrder}','${initialId}','${owner}','premium','paid',
      'processing',null,'initial-payment',now(),199000);
    insert into public.payment_preparations(invitation_id,user_id,payment_order_id,status,wedding_slug,expires_at,content_snapshot)
      select '${initialId}','${owner}','${initialOrder}','active','initial-payment',now()+interval '1 day',
        jsonb_build_object('updated_at',updated_at,'template_id',template_id)
        from public.invitations where id='${initialId}'`);
  sql(`update public.invitations set content='{"new":"private draft"}',template_id='dear-love' where id='${initialId}'`);
  sql(`set role service_role; select public.publish_wedding_invitation('${initialId}','${owner}','initial-payment',${literal(snapshot())},array[]::text[])`);
  assert.equal(sql(`select draft_revision=published_revision from public.invitations where id='${initialId}'`), "f");
  assert.equal(sql(`set role anon; select public.get_published_invitation('initial-payment')->>'template_id'`), "hy-su");
});
test("same-slug republication updates both names and preserves payment, entitlement, RSVP and guestbook", () => {
  const payment = sql("select row_to_json(o) from public.payment_orders o");
  const entitlement = sql("select row_to_json(e) from public.invitation_publication_entitlements e");
  sql(`update public.invitations set content='{"private":"new draft"}' where id='${id}'`);
  assert.equal(sql(`select draft_revision=published_revision from public.invitations where id='${id}'`), "f");
  assert.equal(sql(`set role anon; select public.get_published_invitation('old-wedding')#>>'{snapshot,content,wedding,couple,bride,name}'`), "Original");
  sql(republish("old-wedding"));
  assert.equal(sql(`set role anon; select public.get_published_invitation('old-wedding')#>>'{snapshot,content,wedding,couple,bride,name}'`), "New bride");
  assert.equal(sql(`set role anon; select public.get_published_invitation('old-wedding')#>>'{snapshot,content,wedding,couple,groom,name}'`), "New groom");
  assert.equal(sql(`select draft_revision=published_revision from public.invitations where id='${id}'`), "t");
  assert.equal(sql("select row_to_json(o) from public.payment_orders o"), payment);
  assert.equal(sql("select row_to_json(e) from public.invitation_publication_entitlements e"), entitlement);
  assert.equal(sql(`select full_name from public.invitation_rsvps where invitation_id='${id}'`), "Existing guest");
  assert.equal(sql(`select message from public.guestbook_entries where invitation_id='${id}'`), "Existing message");
});
test("new slug and consecutive republications retain the invitation ID and latest public content", () => {
  for (let index = 1; index <= 3; index++) sql(republish("new-wedding", snapshot(`Bride ${index}`)));
  assert.equal(sql("set role anon; select public.get_published_invitation('old-wedding') is null"), "t");
  assert.equal(sql("set role anon; select public.get_published_invitation('new-wedding')#>>'{snapshot,content,wedding,couple,bride,name}'"), "Bride 3");
  assert.equal(sql(`select count(*) from public.invitations where id='${id}' and owner_id='${owner}'`), "1");
  assert.equal(sql(`select count(*) from public.payment_orders where invitation_id='${id}'`), "1");
});
test("duplicate, reserved, invalid, missing assets and stale revisions preserve the whole prior publication", () => {
  sql(`update public.invitations set wedding_slug='taken-wedding' where id='${other}'`);
  const previous = sql(`select row_to_json(i) from public.invitations i where id='${id}'`);
  for (const slug of ["taken-wedding", "api", "Bad-Slug", "ab", "bad--slug"]) assert.throws(() => sql(republish(slug)));
  const bad = snapshot();
  bad.content.wedding.couple.bride.photo = `storage://${owner}/${id}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg`;
  assert.throws(() => sql(republish("new-wedding", bad)));
  assert.throws(() => sql(republish("new-wedding", snapshot(), { updated: "2000-01-01", draft: "2000-01-01" })));
  assert.equal(sql(`select row_to_json(i) from public.invitations i where id='${id}'`), previous);
});
test("unauthorized callers, wrong owners and expired or revoked entitlements cannot republish", () => {
  assert.throws(() => sql(republish("new-wedding", snapshot(), revision(), stranger)));
  assert.throws(() => sql(republish("new-wedding").replace("set role service_role", "set role authenticated")));
  assert.throws(() => sql(republish("new-wedding").replace("set role service_role", "set role anon")));
  const previous = sql(`select published_snapshot from public.invitations where id='${id}'`);
  sql("update public.invitation_publication_entitlements set expires_at=clock_timestamp()-interval '1 second'");
  assert.throws(() => sql(republish("new-wedding")));
  sql("update public.invitation_publication_entitlements set expires_at=now()+interval '1 day',status='revoked'");
  assert.throws(() => sql(republish("new-wedding")));
  assert.equal(sql(`select published_snapshot from public.invitations where id='${id}'`), previous);
  sql("update public.invitation_publication_entitlements set status='active'");
});
test("simultaneous republications of one saved revision have exactly one winner", async () => {
  const expected = revision();
  const outcomes = await Promise.allSettled([
    run(pg.psql, args(republish("new-wedding", snapshot("Concurrent A"), expected))),
    run(pg.psql, args(republish("new-wedding", snapshot("Concurrent B"), expected))),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
});
test("protected assets cannot be inserted, changed or removed by browser clients", () => {
  const path = `${owner}/${id}/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.jpg`;
  sql(`insert into public.invitation_republication_assets(object_name,invitation_id,owner_id) values ('${path}','${id}','${owner}');
    insert into storage.objects values ('invitation-assets','${path}')`);
  assert.throws(() => sql(`set role authenticated; insert into storage.objects values ('invitation-assets','${path}')`));
  sql(`set role authenticated; update storage.objects set name='changed' where name='${path}'; delete from storage.objects where name='${path}'`);
  assert.equal(sql(`select count(*) from storage.objects where name='${path}'`), "1");
});

test("URL-lock migration prevents service callers from changing a published URL", () => {
  sql(readFileSync(new URL("../supabase/migrations/20261219110000_preserve_republication_url.sql", import.meta.url), "utf8"));
  const before = sql(`select row_to_json(i) from public.invitations i where id='${id}'`);
  assert.throws(() => sql(republish("different-wedding")));
  assert.throws(() => sql(`update public.invitations set wedding_slug='different-wedding' where id='${id}'`));
  assert.equal(sql(`select row_to_json(i) from public.invitations i where id='${id}'`), before);
  assert.throws(() => sql(republish("new-wedding").replace("republish_wedding_invitation(", "republish_wedding_invitation_before_url_lock(")));
  assert.throws(() => sql(republish("new-wedding").replace("set role service_role", "set role authenticated")));
  sql(republish("new-wedding", snapshot("URL preserved")));
  assert.equal(sql(`select wedding_slug from public.invitations where id='${id}'`), "new-wedding");
  assert.equal(sql(`select published_snapshot#>>'{content,wedding,couple,bride,name}' from public.invitations where id='${id}'`), "URL preserved");
});
