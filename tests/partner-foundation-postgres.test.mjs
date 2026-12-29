import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { testPartnerWithdrawals } from "./fixtures/partner-withdrawal-postgres.mjs";
import { testPartnerReleaseWorkflow } from "./fixtures/partner-release-workflow.mjs";
import { testPartnerHistoricalCommission } from "./fixtures/partner-historical-commission.mjs";
import { testPartnerInventory } from "./fixtures/partner-inventory-postgres.mjs";

const run = promisify(execFile);
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const admin = "33333333-3333-4333-8333-333333333333";
const designer = "44444444-4444-4444-8444-444444444444";
const race = "55555555-5555-4555-8555-555555555555";
const invalid = "66666666-6666-4666-8666-666666666666";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const foreignInvitation = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const publication = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
let pg, partnerA, partnerB, policySnapshot;
const args = (query) => ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query];
const sql = (query) => execFileSync(pg.psql, args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const authenticated = (id, query) => `set role authenticated; set request.jwt.claim.sub='${id}'; ${query}`;
const asUser = (id, query) => sql(authenticated(id, query));
const register = (name = "Studio Test", accepted = true) => `select (public.register_partner('${name}','Contact Person','studio@example.test','+84 900 123 456','https://studio.example.test',${accepted})).id`;
const review = (id, action, reason = "Reviewed by Cardora") => `select (public.review_partner('${id}','${action}','${reason}')).status`;
const snapshot = () => sql(`select coalesce(jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname)::text,'[]') from pg_policies p
  where tablename <> 'partners' and tablename not like 'partner_%' and policyname not like 'Partner %restriction'`);

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join("/tmp", "cardora-partner-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  pg = { dir, socket, port: 55000 + process.pid % 9000, ctl: join(bindir, "pg_ctl"), psql: join(bindir, "psql") };
  execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale", "--encoding=UTF8"], { stdio: "ignore" });
  try {
    execFileSync(pg.ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${pg.port} -c listen_addresses=''`, "-w", "start"], { stdio: "pipe" });
    pg.started = true;
    sql(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select current_setting('role',true) $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid,owner_id text,metadata jsonb,
        created_at timestamptz default now(),updated_at timestamptz default now(),unique(bucket_id,name));
      create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to anon,authenticated,service_role;
      grant all on storage.objects to authenticated,service_role;`);
    const migrationDir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort()) {
      if (["20270104100000_partner_immediate_withdrawals.sql","20270105100000_explicit_invitation_drafts.sql","20270106100000_admin_withdrawal_receipts.sql","20270107100000_partner_reunion_customers.sql"].includes(file)) continue;
      if (file === "20261226100000_partner_foundation.sql") policySnapshot = snapshot();
      sql(readFileSync(new URL(file, migrationDir), "utf8"));
    }
    sql(`insert into auth.users(id) values ('${owner}'),('${other}'),('${admin}'),('${designer}'),('${race}'),('${invalid}');
      insert into public.cardora_admins(user_id) values ('${admin}');
      insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration) values
        ('${invitation}','${owner}','hy-su','Personal invitation','{"personal":"kept"}','{}'),
        ('${foreignInvitation}','${other}','hy-su','Unrelated customer','{"private":"unrelated"}','{}');
      insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
        values('${publication}','${foreignInvitation}','${other}','customer-publication','hy-su','{"private":"snapshot"}','{}','published',now());
      insert into public.payment_orders(user_id,invitation_id,publication_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
        values('${other}','${foreignInvitation}','${publication}','basic','customer-publication',129000,123456,now()+interval '30 minutes');`);
    partnerA = asUser(owner, register("Studio A"));
    partnerB = asUser(other, register("Studio B"));
  } catch (error) {
    throw new Error(`${error.stderr?.toString() ?? error.message}\n${readFileSync(join(dir, "log"), "utf8")}`, { cause: error });
  }
});
after(() => {
  if (!pg) return;
  if (pg.started) execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("registration atomically stores pending partner, consent and founding owner", () => {
  assert.equal(asUser(owner, `select studio_name || '|' || status || '|' || terms_version from public.partners where id='${partnerA}'`), "Studio A|pending|foundation-v1");
  assert.equal(asUser(owner, `select role from public.partner_members where partner_id='${partnerA}' and user_id='${owner}'`), "owner");
  assert.match(asUser(owner, `select referral_code from public.partners where id='${partnerA}'`), /^ST[A-Z0-9]{16}$/);
  assert.equal(asUser(owner, `select public.has_active_partner_membership('${partnerA}')`), "f");
  assert.throws(() => asUser(invalid, register("X")), /check constraint/);
  assert.equal(sql(`select count(*) from public.partners where created_by='${invalid}'`), "0");
  assert.equal(sql(`select count(*) from public.partner_members where user_id='${invalid}'`), "0");
  assert.throws(() => asUser(invalid, register("Studio invalid", false)), /Accept partner terms/);
  assert.throws(() => sql(`set role anon; ${register()}`), /permission denied/);
  assert.throws(() => sql(`set role authenticated; ${register()}`), /Sign in to register/);
  assert.throws(() => sql(`begin;
    create function public.test_owner_failure() returns trigger language plpgsql as $$ begin raise exception 'simulated owner failure'; end $$;
    create trigger test_owner_failure before insert on public.partner_members for each row execute function public.test_owner_failure();
    ${authenticated(invalid, register("Rollback Studio"))}; commit;`), /simulated owner failure/);
  assert.equal(sql(`select count(*) from public.partners where created_by='${invalid}'`), "0", "Owner creation failure must roll back the partner too");
});

test("rapid simultaneous registration and retries preserve one original application", async () => {
  const results = await Promise.all(Array.from({ length: 6 }, () => run(pg.psql, args(authenticated(race, register("Concurrent Studio"))))));
  const ids = results.map((item) => item.stdout.trim());
  assert.equal(new Set(ids).size, 1);
  assert.equal(asUser(race, register("Changed retry")), ids[0]);
  assert.equal(sql(`select studio_name from public.partners where created_by='${race}'`), "Concurrent Studio");
  assert.equal(sql(`select count(*) from public.partner_members where user_id='${race}'`), "1");
  assert.equal(sql(`select count(*) from public.partners where created_by='${race}'`), "1");
});

test("cross-partner read isolation and unauthorized mutation/role escalation", () => {
  assert.equal(asUser(owner, `select count(*) from public.partners where id='${partnerB}'`), "0");
  assert.equal(asUser(other, `select count(*) from public.partner_members where partner_id='${partnerA}'`), "0");
  assert.equal(asUser(owner, `select public.is_partner_member('${partnerB}')`), "f");
  for (const user of [owner, other, designer]) {
    assert.throws(() => asUser(user, `insert into public.partner_members(partner_id,user_id,role) values('${partnerA}','${designer}','owner')`), /permission denied/);
    assert.throws(() => asUser(user, `update public.partner_members set role='owner'`), /permission denied/);
    assert.throws(() => asUser(user, `delete from public.partner_members`), /permission denied/);
    assert.throws(() => asUser(user, `update public.partners set status='active'`), /permission denied/);
    assert.throws(() => asUser(user, review(partnerA, "approve")), /administrator required/);
  }
  assert.throws(() => sql(`set role service_role; ${review(partnerA, "approve")}`), /permission denied/);
  assert.throws(() => sql(`set role anon; select * from public.partners`), /permission denied/);
});

test("administrator approval is audited, idempotent and immediately activates membership", () => {
  assert.equal(asUser(admin, `select count(*) from public.partners`), "3");
  assert.equal(asUser(admin, review(partnerA, "approve")), "active");
  const metadata = sql(`select approved_by || '|' || approved_at::text from public.partners where id='${partnerA}'`);
  assert.ok(metadata.startsWith(admin));
  assert.equal(asUser(admin, review(partnerA, "approve")), "active");
  assert.equal(sql(`select approved_by || '|' || approved_at::text from public.partners where id='${partnerA}'`), metadata);
  assert.equal(asUser(owner, `select public.has_active_partner_membership('${partnerA}')`), "t");
  assert.throws(() => asUser(admin, review(partnerA, "reject")), /status has changed/);
  assert.throws(() => asUser(admin, review(partnerB, "suspend")), /status has changed/);
});

test("rejection and suspension retain status visibility but deny active partner privileges", () => {
  assert.throws(() => asUser(admin, review(partnerB, "reject", "")), /reason is required/);
  assert.equal(asUser(admin, review(partnerB, "reject")), "rejected");
  assert.equal(asUser(other, `select public.has_active_partner_membership('${partnerB}')`), "f");
  assert.equal(asUser(other, `select rejected_by::text || '|' || rejection_reason from public.partners where id='${partnerB}'`), `${admin}|Reviewed by Cardora`);
  assert.equal(asUser(admin, review(partnerA, "suspend", "Suspension reason")), "suspended");
  assert.equal(asUser(owner, `select public.has_active_partner_membership('${partnerA}')`), "f");
  assert.equal(asUser(owner, `select suspended_by::text || '|' || suspension_reason from public.partners where id='${partnerA}'`), `${admin}|Suspension reason`);
  assert.throws(() => asUser(admin, review(partnerA, "approve")), /status has changed/);
  assert.throws(() => asUser(admin, review(partnerB, "approve")), /status has changed/);
  sql(`delete from public.cardora_admins where user_id='${admin}'`);
  assert.throws(() => asUser(admin, review(partnerA, "suspend")), /administrator required/);
  sql(`insert into public.cardora_admins(user_id) values('${admin}')`);
});

test("all membership roles preserve personal accounts and allow multi-organization membership", () => {
  const activePartner = sql(`select id from public.partners where created_by='${race}'`);
  asUser(admin, review(activePartner, "approve"));
  for (const role of ["manager", "designer", "sales"]) {
    sql(`insert into public.partner_members(partner_id,user_id,role) values('${activePartner}','${designer}','${role}')`);
    assert.equal(asUser(designer, `select role from public.partner_members where partner_id='${activePartner}'`), role);
    assert.equal(asUser(designer, `select public.has_active_partner_membership('${activePartner}')`), "t");
    assert.throws(() => asUser(designer, review(activePartner, "suspend")), /administrator required/);
    sql(`delete from public.partner_members where partner_id='${activePartner}' and user_id='${designer}'`);
  }
  sql(`insert into public.partner_members(partner_id,user_id,role) values('${activePartner}','${owner}','manager')`);
  assert.equal(asUser(owner, "select count(*) from public.partners"), "2");
  assert.equal(asUser(owner, `select content->>'personal' from public.invitations where id='${invitation}'`), "kept");
  asUser(owner, `update public.invitations set title='Still personal' where id='${invitation}'`);
  assert.equal(asUser(owner, `select title from public.invitations where id='${invitation}'`), "Still personal");
});

test("partner foundation grants no access to unrelated invitations, payments, publications, entitlements or personal data", () => {
  assert.equal(snapshot(), policySnapshot, "Existing RLS policies must remain unchanged");
  for (const user of [owner, designer]) {
    assert.equal(asUser(user, `select count(*) from public.invitations where id='${foreignInvitation}'`), "0");
    assert.equal(asUser(user, `select count(*) from public.invitation_publications where id='${publication}'`), "0");
    assert.equal(asUser(user, `select count(*) from public.payment_orders where invitation_id='${foreignInvitation}'`), "0");
    assert.throws(() => asUser(user, "select * from public.invitation_publication_entitlements"), /permission denied/);
    assert.throws(() => asUser(user, "select * from auth.users"), /permission denied/);
    assert.throws(() => asUser(user, "update public.payment_orders set amount=1"), /permission denied/);
  }
  assert.equal(asUser(other, `select count(*) from public.invitation_publications where id='${publication}'`), "1");
  assert.equal(asUser(other, `select amount from public.payment_orders where invitation_id='${foreignInvitation}'`), "129000");
});

test("database invariants prohibit orphan ownership, duplicate referrals and malformed data", () => {
  assert.throws(() => sql(`delete from public.partner_members where partner_id='${partnerA}' and role='owner'`), /founding owner/);
  assert.throws(() => sql(`update public.partner_members set role='manager' where partner_id='${partnerA}' and role='owner'`), /founding owner/);
  assert.throws(() => sql(`update public.partner_members set user_id='${designer}' where partner_id='${partnerA}' and role='owner'`), /immutable/);
  assert.throws(() => sql(`update public.partners set referral_code=(select referral_code from public.partners where id='${partnerB}') where id='${partnerA}'`), /immutable/);
  assert.throws(() => sql(`update public.partners set contact_email='not-email' where id='${partnerA}'`), /check constraint/);
  assert.throws(() => sql(`update public.partners set website_url='javascript:alert(1)' where id='${partnerA}'`), /check constraint/);
  assert.throws(() => sql(`update public.partners set logo_url='data:bad' where id='${partnerA}'`), /check constraint/);
  assert.throws(() => sql(`insert into public.partner_members(partner_id,user_id,role) values('${partnerA}','${designer}','admin')`), /check constraint/);
  assert.throws(() => sql(`insert into public.partners(studio_name,referral_code,contact_name,contact_email,contact_phone,created_by,terms_version)
    select 'Duplicate Studio',referral_code,'Contact Person','x@example.test','0900123456','${invalid}','foundation-v1' from public.partners where id='${partnerA}'`), /unique constraint/);
});

test("settings are scoped to the active founding owner and preserve legacy memberships and customer policies", () => {
  const activePartner = sql(`select id from public.partners where created_by='${race}'`);
  const settings = (id, name = "Updated Studio", website = "https://studio.example.test") =>
    `select (public.update_partner_settings('${id}','${name}','Business Contact','Business@Example.test','0900123456','${website}')).studio_name`;
  const protectedFields = () => sql(`select referral_code || '|' || status || '|' || approved_by || '|' || approved_at::text || '|' || created_by from public.partners where id='${activePartner}'`);
  const identity = protectedFields();
  assert.equal(asUser(race, settings(activePartner)), "Updated Studio", "owner may update");
  assert.throws(() => asUser(owner, settings(activePartner, "Managed Studio")), /Founding owner/, "legacy manager cannot update");
  assert.equal(sql(`select role from public.partner_members where partner_id='${activePartner}' and user_id='${owner}'`), "manager");
  assert.equal(sql(`select contact_email from public.partners where id='${activePartner}'`), "business@example.test");
  assert.equal(protectedFields(), identity);
  for (const role of ["designer", "sales"]) {
    sql(`insert into public.partner_members(partner_id,user_id,role) values('${activePartner}','${designer}','${role}')`);
    assert.throws(() => asUser(designer, settings(activePartner)), /Founding owner/);
    sql(`delete from public.partner_members where partner_id='${activePartner}' and user_id='${designer}'`);
  }
  assert.throws(() => asUser(other, settings(activePartner)), /Founding owner/);
  assert.throws(() => asUser(admin, settings(activePartner)), /Founding owner/, "admin alone is not a settings membership");
  assert.throws(() => asUser(owner, settings(partnerA)), /Active partner/);
  assert.throws(() => asUser(other, settings(partnerB)), /Active partner/);
  const pendingPartner = asUser(invalid, register("Pending Settings Studio"));
  assert.throws(() => asUser(invalid, settings(pendingPartner)), /Active partner/);
  assert.throws(() => sql(`set role anon; ${settings(activePartner)}`), /permission denied/);
  assert.throws(() => sql(`set role service_role; ${settings(activePartner)}`), /permission denied/);
  for (const website of ["javascript:alert(1)", "https://user:pass@host.test", "https://host.test/a b"]) {
    assert.throws(() => asUser(race, settings(activePartner, "Invalid Studio", website)), /Invalid business details/);
  }
  assert.throws(() => asUser(race, settings(activePartner, "X")), /check constraint/);
  assert.equal(asUser(race, settings(activePartner, "Final Studio", "")), "Final Studio");
  assert.equal(sql(`select website_url is null from public.partners where id='${activePartner}'`), "t");
  assert.equal(snapshot(), policySnapshot);
  assert.equal(asUser(owner, `select title from public.invitations where id='${invitation}'`), "Still personal");
});

test("settings rechecks active status after a concurrent administrator suspension", async () => {
  const activePartner = sql(`select id from public.partners where created_by='${race}'`);
  assert.equal(asUser(race, `select public.has_active_partner_membership('${activePartner}')`), "t");
  const suspension = run(pg.psql, args(`set application_name='partner-suspension-test'; begin;
    select id from public.partners where id='${activePartner}' for update;
    ${authenticated(admin, `select pg_sleep(1); ${review(activePartner, "suspend", "Concurrent suspension")}`)}; commit;`));
  let locked = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    if (sql("select count(*) from pg_stat_activity where application_name='partner-suspension-test' and wait_event='PgSleep'") === "1") { locked = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(locked, "Admin transaction must hold the organization lock before settings starts");
  const update = run(pg.psql, args(authenticated(race, `select public.update_partner_settings(
    '${activePartner}','Race Updated','Business Contact','studio@example.test','0900123456','')`)));
  await Promise.all([suspension, assert.rejects(update, /Active partner required/)]);
  assert.equal(sql(`select studio_name from public.partners where id='${activePartner}'`), "Final Studio");
});

test("partner customers and multiple business invitations are atomic, isolated and retry safe", async () => {
  const seller = "77777777-7777-4777-8777-777777777777";
  const customer = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const first = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const second = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  sql(`insert into auth.users values('${seller}')`);
  const partner = asUser(seller, register("Sales Partner"));
  asUser(admin, review(partner, "approve"));
  const save = (name, archived = false, create = true) => `select (public.save_partner_customer('${partner}','${customer}',
    '${name}','Groom Name','0900123456','customer@example.test','2027-03-01','Notes',${archived},${create})).bride_name`;
  assert.equal(asUser(seller, save("Bride Name")), "Bride Name");
  assert.equal(asUser(seller, save("Changed retry")), "Bride Name");
  assert.equal(asUser(seller, save("Updated Bride", false, false)), "Updated Bride");
  assert.equal(asUser(owner, `select count(*) from public.partner_customers where partner_id='${partner}'`), "0");
  assert.throws(() => asUser(owner, save("Hijack")), /Active founding owner/);
  const create = (id) => `select public.create_partner_invitation('${partner}','${customer}','${id}','hy-su',
    '{"version":1,"wedding":{"id":"${id}","couple":{"bride":{"name":"Wrong","fullName":"Wrong"},"groom":{"name":"Wrong","fullName":"Wrong"}}},
    "draft":{"brideName":"Wrong","groomName":"Wrong","date":"2027-03-01"},"artwork":null,"images":{}}','{}')`;
  const results = await Promise.all(Array.from({ length: 4 }, () => run(pg.psql, args(authenticated(seller, create(first))))));
  assert.ok(results.every((result) => result.stdout.trim() === first));
  assert.equal(asUser(seller, create(second)), second);
  assert.equal(asUser(seller, "select count(*) from public.partner_invitations"), "2");
  assert.equal(asUser(seller, `select content#>>'{draft,brideName}' from public.invitations where id='${first}'`), "Updated Bride");
  assert.equal(asUser(seller, `select content#>>'{wedding,couple,groom,name}' from public.invitations where id='${first}'`), "Groom Name");
  assert.throws(() => asUser(seller, create(invitation)), /duplicate key/);
  assert.equal(sql(`select count(*) from public.partner_invitations where invitation_id='${invitation}'`), "0");
  assert.throws(() => sql(`update public.partner_invitations set customer_id='${invalid}' where invitation_id='${first}'`), /immutable/);
  assert.throws(() => sql(`insert into public.partner_invitations(invitation_id,partner_id,customer_id) values('${invitation}','${partner}','${customer}')`), /owner mismatch/);
  assert.throws(() => asUser(seller, `update public.partner_customers set archived=true`), /permission denied/);
  asUser(seller, save("Updated Bride", true, false));
  assert.equal(asUser(seller, create(first)), first, "existing creation retries still recover after archive");
  assert.throws(() => asUser(seller, create("99999999-9999-4999-8999-999999999999")), /Active customer/);
  asUser(seller, save("Updated Bride", false, false));
  asUser(seller, `update public.invitations set title='Saved business draft' where id='${first}'`);
  assert.equal(asUser(seller, `select title from public.invitations where id='${first}'`), "Saved business draft");
  const asset = `${seller}/${first}/12345678-1234-4234-8234-123456789012.jpg`;
  sql(`insert into storage.objects(bucket_id,name,owner,owner_id) values('invitation-assets','${asset}','${seller}','${seller}')`);
  assert.equal(asUser(seller, `select count(*) from storage.objects where name='${asset}'`), "1");
  assert.throws(() => asUser(seller, `delete from public.invitations where id='${first}'`), /foreign key constraint/,
    "Deleting a business draft must not erase the classification protecting retained assets");
  assert.equal(sql(`select count(*) from public.partner_invitations where invitation_id='${first}'`), "1");
  assert.throws(() => asUser(seller, `insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
    values('${first}','${seller}','hy-su','Personal bypass','{}','{}')`), /duplicate key/);
  sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values('${first}','${seller}','business-one','hy-su','{}','{}','published',now()),
      ('${first}','${seller}','business-two','hy-su','{}','{}','published',now())`);
  assert.equal(asUser(seller, `select count(*) from public.invitation_publications where invitation_id='${first}'`), "2");
  sql(`insert into public.payment_orders(user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
    values('${seller}','${first}','basic','business-one',129000,987654,now()+interval '30 minutes')`);
  asUser(admin, review(partner, "suspend"));
  assert.equal(asUser(seller, `select count(*) from public.invitations where id='${first}'`), "0", "direct editor read denied");
  assert.equal(asUser(seller, `select count(*) from public.invitation_publications where invitation_id='${first}'`), "0");
  assert.equal(asUser(seller, `select count(*) from public.payment_orders where invitation_id='${first}'`), "0");
  assert.equal(asUser(seller, `select count(*) from storage.objects where name='${asset}'`), "0");
  assert.throws(() => asUser(seller, `insert into storage.objects(bucket_id,name,owner,owner_id)
    values('invitation-assets','${seller}/${first}/12345678-1234-4234-8234-123456789013.jpg','${seller}','${seller}')`), /row-level security/);
  assert.equal(asUser(seller, "select count(*) from public.partner_customers"), "0");
  assert.equal(asUser(seller, `update public.invitations set title='Bypass' where id='${first}' returning id`), "");
  assert.throws(() => asUser(seller, `select public.unpublish_wedding_invitation('${first}')`), /restricted/);
  assert.throws(() => asUser(seller, save("Restricted")), /Active founding owner/);
  assert.throws(() => sql(`insert into public.payment_orders(user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
    values('${seller}','${second}','basic','business-three',129000,987655,now()+interval '30 minutes')`), /restricted/);
  assert.throws(() => sql(`set role service_role; select public.republish_wedding_invitation('${first}','${seller}','business-one','{}',array[]::text[],now(),now(),'basic')`), /restricted/);
  const managedPublication = sql(`select id from public.invitation_publications where slug='business-two'`);
  assert.throws(() => sql(`set role service_role; select public.update_invitation_publication_snapshot('${managedPublication}','${first}','${seller}',now(),'{}','basic')`), /restricted/);
  // Verified fulfillment is a service action, not an owner bypass.
  sql(`update public.payment_orders set status='paid',paid_at=now() where provider_order_code=987654`);
  assert.equal(sql(`select status from public.payment_orders where provider_order_code=987654`), "paid");
  assert.equal(asUser(owner, `select title from public.invitations where id='${invitation}'`), "Still personal");
});

test("referral first touch, immutable payment snapshots and earned commission ledger are isolated and exact", async () => {
  const seller = "81818181-8181-4181-8181-818181818181";
  const buyer = "82828282-8282-4282-8282-828282828282";
  const secondSeller = "83838383-8383-4383-8383-838383838383";
  const customer = "84848484-8484-4484-8484-848484848484";
  const personal = "85858585-8585-4585-8585-858585858585";
  const business = "86868686-8686-4686-8686-868686868686";
  const buyerInvitation = "87878787-8787-4787-8787-878787878787";
  sql(`insert into auth.users(id) values('${seller}'),('${buyer}'),('${secondSeller}')`);
  const partner = asUser(seller, register("Commission Partner"));
  const secondPartner = asUser(secondSeller, register("Second Commission Partner"));
  asUser(admin, review(partner,"approve")); asUser(admin,review(secondPartner,"approve"));
  const code = sql(`select referral_code from public.partners where id='${partner}'`);
  const secondCode = sql(`select referral_code from public.partners where id='${secondPartner}'`);
  const issue = (ref, existing = null, actor = null) => sql(`set role service_role; select public.issue_partner_referral('${ref}',${existing ? `'${existing}'` : "null"},${actor ? `'${actor}'` : "null"})`);
  assert.equal(issue("INVALID"), "");
  assert.equal(issue(code,null,seller), "", "known self-referral is rejected");
  const visit = JSON.parse(issue(code));
  const nextVisit = JSON.parse(issue(secondCode,visit.token));
  assert.equal(nextVisit.token,visit.token,"first eligible cookie is preserved");
  assert.equal(sql(`set role service_role; select public.bind_partner_referral('${visit.token}','${buyer}')`),"t");
  const another = JSON.parse(issue(secondCode));
  sql(`set role service_role; select public.bind_partner_referral('${another.token}','${buyer}')`);
  assert.equal(sql(`select partner_id from public.partner_referral_attributions where user_id='${buyer}'`),partner,"Auth binding first-touch wins");
  assert.equal(sql(`set role service_role; select public.bind_partner_referral('${visit.token}','${seller}')`),"f");
  const expired = "88888888-8888-4888-8888-888888888888";
  sql(`insert into public.partner_referral_visits(token,partner_id,created_at,expires_at)
    values('${expired}','${partner}',now()-interval '31 days',now()-interval '1 day')`);
  assert.equal(sql(`set role service_role; select public.bind_partner_referral('${expired}','${buyer}')`),"f");
  const laterBuyer="90909090-9090-4090-9090-909090909090";
  sql(`insert into auth.users(id) values('${laterBuyer}');
    insert into public.partner_referral_attributions(user_id,token,partner_id,attributed_at,expires_at)
    select '${laterBuyer}',token,partner_id,created_at,expires_at from public.partner_referral_visits where token='${expired}'`);
  assert.equal(sql(`set role service_role; select public.bind_partner_referral('${another.token}','${laterBuyer}')`),"t");
  assert.equal(sql(`select partner_id from public.partner_referral_attributions where user_id='${laterBuyer}'`),secondPartner,"expired first touch permits a new valid referral");
  assert.throws(()=>asUser(buyer,`select public.issue_partner_referral('${code}',null,null)`),/permission denied/);
  assert.throws(()=>asUser(buyer,`select public.bind_partner_referral('${another.token}','${buyer}')`),/permission denied/);
  sql(`insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration) values
    ('${personal}','${seller}','hy-su','Personal','{}','{}'),
    ('${business}','${seller}','hy-su','Business','{}','{}'),
    ('${buyerInvitation}','${buyer}','hy-su','Private buyer content','{}','{}');
    insert into public.partner_customers(id,partner_id,bride_name,groom_name) values('${customer}','${partner}','Bride','Groom');
    insert into public.partner_invitations(invitation_id,partner_id,customer_id) values('${business}','${partner}','${customer}')`);
  let providerCode=823456;
  const order = (invitationId,userId,amount=129000,plan="basic") => {
    providerCode++;
    const publication=sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
      values('${invitationId}','${userId}','commission-${providerCode}','hy-su','{}','{}','published',now()) returning id`);
    return sql(`insert into public.payment_orders(user_id,invitation_id,publication_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
      values('${userId}','${invitationId}','${publication}','${plan}','commission-${providerCode}',${amount},${providerCode},now()+interval '30 minutes') returning id`);
  };
  const fulfill=(id,live=true,verify=true) => {
    if(live) sql(`set role service_role; select public.mark_partner_live_checkout('${id}',(select user_id from public.payment_orders where id='${id}'))`);
    sql(`update public.payment_orders set provider_payment_link_id='link-${id}' where id='${id}'`);
    if(verify) sql(`set role service_role; select public.record_verified_payment(
      (select provider_order_code from public.payment_orders where id='${id}'),'link-${id}',
      (select amount from public.payment_orders where id='${id}'),now(),'verified-${id}')`);
    else sql(`update public.payment_orders set status='paid',paid_at=now() where id='${id}'`);
    sql(`update public.invitation_publication_entitlements e set package_id=p.plan_key
      from public.payment_orders p where p.id='${id}' and e.publication_id=p.publication_id;
      insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,publication_id,package_id,status,expires_at)
      select user_id,invitation_id,'payment',publication_id,plan_key,'active',now()+interval '1 year' from public.payment_orders p where id='${id}'
        and not exists(select 1 from public.invitation_publication_entitlements e where e.publication_id=p.publication_id);
      insert into public.payment_fulfillment_attempts(payment_order_id,status,lease_expires_at,finished_at)
      values('${id}','completed',now(),now())`);
    if(!verify) {
      assert.throws(()=>sql(`update public.payment_orders set fulfillment_status='completed',fulfilled_at=now() where id='${id}'`),/verified payment/);
      sql(`update public.payment_orders set fulfillment_status='failed' where id='${id}'`);
      return;
    }
    sql(`update public.payment_orders set fulfillment_status='completed',fulfilled_at=now() where id='${id}'`);
  };
  const personalOrder=order(personal,seller);
  assert.equal(sql(`select count(*) from public.partner_payment_attributions where payment_order_id='${personalOrder}'`),"0");
  const referralOrder=order(buyerInvitation,buyer);
  const directOrder=order(business,seller);
  assert.equal(sql(`select source||'|'||rate_bps||'|'||eligible_amount from public.partner_payment_attributions where payment_order_id='${directOrder}'`),"direct_sale|3000|129000");
  assert.equal(sql(`select source from public.partner_payment_attributions where payment_order_id='${referralOrder}'`),"referral");
  assert.throws(()=>asUser(seller,`select public.set_partner_commission_rate('${partner}',4500)`),/Administrator/);
  asUser(admin,`select public.set_partner_commission_rate('${partner}',3333)`);
  assert.equal(sql(`set role service_role; select public.record_partner_commission('${directOrder}')`),"f","unpaid cannot credit");
  fulfill(referralOrder);fulfill(directOrder);
  const incremental=order(business,seller,50000,"luxury");
  assert.equal(sql(`select rate_bps from public.partner_payment_attributions where payment_order_id='${directOrder}'`),"3000");
  assert.equal(sql(`select rate_bps from public.partner_payment_attributions where payment_order_id='${incremental}'`),"3333");
  fulfill(incremental);
  assert.throws(()=>asUser(admin,`select public.set_partner_commission_rate('${partner}',10001)`),/Invalid rate/);
  const auditBefore=sql("select count(*) from public.partner_commission_rate_audit");
  asUser(admin,`select public.set_partner_commission_rate('${partner}',3333)`);
  assert.equal(sql("select count(*) from public.partner_commission_rate_audit"),auditBefore);
  asUser(admin,"select public.set_default_partner_commission_rate(2500)");
  assert.equal(sql("select default_rate_bps from public.partner_commission_settings"),"2500");
  asUser(admin,"select public.set_default_partner_commission_rate(3000)");
  assert.throws(()=>sql(`update public.partner_payment_attributions set rate_bps=9000 where payment_order_id='${directOrder}'`),/append-only/);
  assert.throws(()=>asUser(seller,`insert into public.partner_commission_ledger(payment_order_id) values('${directOrder}')`),/permission denied/);
  for (const status of ["cancelled","expired","failed"]) {
    const invalidOrder=order(business,seller);
    sql(`update public.payment_orders set status='${status}' where id='${invalidOrder}'`);
    assert.equal(sql(`set role service_role; select public.record_partner_commission('${invalidOrder}')`),"f");
  }
  const development=order(business,seller);
  fulfill(development,false,true);
  const unverifiedInvitation="89898989-8989-4989-8989-898989898989";
  sql(`insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
    values('${unverifiedInvitation}','${seller}','hy-su','Unverified','{}','{}');
    insert into public.partner_invitations(invitation_id,partner_id,customer_id) values('${unverifiedInvitation}','${partner}','${customer}')`);
  const unverified=order(unverifiedInvitation,seller);
  fulfill(unverified,true,false);
  assert.equal(sql(`select count(*) from public.partner_commission_ledger where payment_order_id in ('${development}','${unverified}')`),"0");
  assert.equal(sql(`select amount from public.partner_commission_ledger where payment_order_id='${incremental}'`),"16665","integer floor on actual incremental amount");
  await Promise.all(Array.from({length:5},()=>run(pg.psql,args(`set role service_role; select public.record_partner_commission('${directOrder}')`))));
  assert.equal(sql(`select count(*) from public.partner_commission_ledger where payment_order_id='${directOrder}'`),"1");
  assert.equal(asUser(seller,`select count(*) from public.invitations where id='${buyerInvitation}'`),"0","referral grants no customer content access");
  assert.equal(asUser(secondSeller,`select count(*) from public.partner_commission_ledger where partner_id='${partner}'`),"0");
  assert.throws(()=>asUser(secondSeller,`select public.read_partner_commissions('${partner}')`),/access denied/);
  const data=JSON.parse(asUser(seller,`select public.read_partner_commissions('${partner}')`));
  assert.equal(data.eligibleSales,308000);assert.equal(data.earnedCommissions,94065);assert.equal(data.attributedOrders,3);
  assert.ok(!JSON.stringify(data).includes(buyer));
  const referrals=JSON.parse(asUser(seller,`select public.read_partner_referred_customers('${partner}')`));
  const referred=referrals.find((row)=>row.id===sql(`select md5('${partner}'||':'||'${buyer}')`));
  assert.equal(referred.eligibleSales,129000);
  assert.equal(referred.earnedCommissions,38700);
  assert.equal(referred.attributedOrders,1);
  const inventory=JSON.parse(asUser(seller,`select public.read_partner_inventory('${partner}')`));
  assert.equal(inventory.counts.referredCustomers,referrals.length);
  assert.equal(inventory.counts.referredInvitations,1);
  assert.equal(inventory.counts.customers,inventory.counts.directCustomers+referrals.length);
  assert.equal(inventory.counts.invitations,inventory.counts.directInvitations+1);
  assert.equal(inventory.referredInvitations[0].eligibleSales,129000);
  assert.equal(inventory.referredInvitations[0].earnedCommissions,38700);
  assert.ok(!JSON.stringify(inventory).includes(buyerInvitation));
  assert.ok(!JSON.stringify(inventory).includes(buyer));
  assert.ok(!JSON.stringify(inventory).includes(referralOrder));
  assert.deepEqual(JSON.parse(asUser(admin,`select public.read_partner_inventory('${partner}')`)),inventory);
  assert.throws(()=>asUser(secondSeller,`select public.read_partner_inventory('${partner}')`),/access denied/);
  assert.throws(()=>sql(`set role anon; select public.read_partner_inventory('${partner}')`),/permission denied/);
  assert.throws(()=>sql(`set role service_role; select public.read_partner_inventory('${partner}')`),/permission denied/);
  assert.ok(!JSON.stringify(referrals).includes(buyer));
  assert.ok(!JSON.stringify(referrals).includes(visit.token),"never disclose the bearer token");
  assert.ok(!JSON.stringify(referrals).includes(buyerInvitation));
  assert.throws(()=>asUser(secondSeller,`select public.read_partner_referred_customers('${partner}')`),/access denied/);
  assert.throws(()=>sql(`set role anon; select public.read_partner_referred_customers('${partner}')`),/permission denied/);
  assert.throws(()=>sql(`set role service_role; select public.read_partner_referred_customers('${partner}')`),/permission denied/);
  const credit=sql(`select id from public.partner_commission_ledger where payment_order_id='${referralOrder}'`);
  assert.throws(()=>asUser(seller,`update public.partner_commission_ledger set amount=999999 where id='${credit}'`),/permission denied/);
  assert.throws(()=>asUser(seller,`delete from public.partner_commission_ledger where id='${credit}'`),/permission denied/);
  assert.throws(()=>asUser(seller,`select public.reverse_partner_commission('${credit}','Self reversal')`),/Administrator/);
  const reversed=asUser(admin,`select public.reverse_partner_commission('${credit}','Confirmed full refund')`);
  assert.equal(asUser(admin,`select public.reverse_partner_commission('${credit}','Retry full refund')`),reversed);
  const net=JSON.parse(asUser(seller,`select public.read_partner_commissions('${partner}')`));
  assert.equal(net.earnedCommissions,55365);assert.equal(net.eligibleSales,179000);assert.equal(net.attributedOrders,2);
  const reversedReferrals=JSON.parse(asUser(seller,`select public.read_partner_referred_customers('${partner}')`));
  assert.equal(reversedReferrals.find((row)=>row.id===referred.id).earnedCommissions,0);
  assert.equal(reversedReferrals.find((row)=>row.id===referred.id).eligibleSales,0);
  assert.equal(JSON.parse(asUser(seller,`select public.read_partner_inventory('${partner}')`)).counts.referredInvitations,0);
  assert.throws(()=>sql(`delete from public.partner_commission_ledger where id='${credit}'`),/append-only/);
  const deferred=order(business,seller);
  sql(`create function public.test_commission_outage() returns trigger language plpgsql as $$
    begin if new.payment_order_id='${deferred}' then raise exception 'simulated ledger outage'; end if; return new; end $$;
    create trigger test_commission_outage before insert on public.partner_commission_ledger for each row execute function public.test_commission_outage()`);
  fulfill(deferred);
  assert.equal(sql(`select fulfillment_status from public.payment_orders where id='${deferred}'`),"completed","ledger failure never rolls back customer fulfillment");
  const failedRecovery=JSON.parse(sql("set role service_role; select public.reconcile_partner_commissions(1)"));
  assert.equal(failedRecovery.failed,1);
  assert.equal(sql(`select attempts from public.partner_commission_recovery_attempts where payment_order_id='${deferred}'`),"1","reconciliation failures are persisted for review and fair retries");
  const untouched=order(business,seller);
  sql("alter table public.payment_orders disable trigger record_completed_partner_commission");
  fulfill(untouched);
  sql("alter table public.payment_orders enable trigger record_completed_partner_commission");
  const rotated=JSON.parse(sql("set role service_role; select public.reconcile_partner_commissions(1)"));
  assert.equal(rotated.credited,1,"untouched eligible orders are not starved by an older failing credit");
  assert.equal(rotated.failed,0);
  sql("drop trigger test_commission_outage on public.partner_commission_ledger; drop function public.test_commission_outage()");
  assert.equal(sql(`select count(*) from public.partner_commission_ledger where payment_order_id='${deferred}'`),"0");
  const recovered=JSON.parse(sql("set role service_role; select public.reconcile_partner_commissions(100)"));
  assert.equal(recovered.credited,1);assert.equal(recovered.failed,0);
  const originalPublication=sql(`select publication_id from public.payment_orders where id='${directOrder}'`);
  const upgrade=JSON.parse(sql(`set role service_role; select public.create_publication_upgrade_payment_order('${originalPublication}','${seller}','premium',${Date.now()*100+10000})`));
  const upgradeId=upgrade.order_id;
  assert.equal(sql(`select amount||':'||upgrade_from_plan from public.payment_orders where id='${upgradeId}'`),"120000:basic");
  assert.equal(sql(`select eligible_amount from public.partner_payment_attributions where payment_order_id='${upgradeId}'`),"120000","real upgrade snapshots only incremental amount");
  fulfill(upgradeId);
  assert.equal(sql(`select amount from public.partner_commission_ledger where payment_order_id='${upgradeId}'`),"39996");
  const beforeSuspension=order(buyerInvitation,buyer);
  asUser(admin,review(partner,"suspend"));
  assert.equal(issue(code),"","suspended partners cannot issue new referrals");
  fulfill(beforeSuspension);
  const afterSuspension=order(buyerInvitation,buyer);
  assert.equal(sql(`select count(*) from public.partner_payment_attributions where payment_order_id='${afterSuspension}'`),"0");
  assert.equal(sql(`select count(*) from public.partner_commission_ledger where payment_order_id='${beforeSuspension}'`),"1","honor active checkout snapshot after suspension");
  assert.throws(()=>asUser(seller,`select public.read_partner_commissions('${partner}')`),/access denied/);
  assert.throws(()=>asUser(seller,`select public.read_partner_referred_customers('${partner}')`),/access denied/);
});

test("legacy withdrawal accounting, bank protection and payout lifecycle", async (t) => {
  await testPartnerWithdrawals(t,{sql,asUser,run,args,pg,admin,register,review});
});

test("isolated partner release journey connects business publication, commission and manual payout", async () => {
  await testPartnerReleaseWorkflow({ sql, asUser, admin, register, review });
});
test("partner inventory deduplicates customers, publication sources and paid upgrades without private access",()=>{
  testPartnerInventory({sql,asUser,admin,register,review});
});

test("read-only release verification scripts inspect the populated migration chain", async () => {
  for (const name of ["partner_release_preflight.sql", "partner_release_postmigration.sql"]) {
    const script = readFileSync(new URL(`../supabase/verification/${name}`, import.meta.url), "utf8");
    const result = await run(pg.psql, args(script));
    assert.doesNotMatch(result.stdout + result.stderr, /FAIL:|BLOCK:|NOTICE:\s+FAIL/, name);
    assert.match(result.stdout, /PASS/, name);
  }
});

test("existing checkout and entitlement integration passes against the complete migration chain", async () => {
  sql("create database publication_compat template postgres");
  const compat = (query) => {
    const parameters = args(query);
    parameters[parameters.indexOf("-d") + 1] = "publication_compat";
    return execFileSync(pg.psql, parameters, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  };
  compat(`truncate auth.users cascade;
    alter table auth.users add column aud text, add column role text, add column email text,
      add column encrypted_password text, add column email_confirmed_at timestamptz;
    create or replace function auth.role() returns text language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),current_setting('role',true)) $$;`);
  const url = `postgresql://postgres@127.0.0.1:${pg.port}/publication_compat?host=${encodeURIComponent(pg.socket)}`;
  const env = { ...process.env, CARDORA_PAYMENT_TEST_DATABASE_URL: url, CARDORA_ENTITLEMENT_TEST_DATABASE_URL: url };
  delete env.NODE_TEST_CONTEXT;
  const result = await run(process.execPath, ["--experimental-strip-types", "--test", "--test-reporter=tap",
    "tests/payment-publication-checkout-postgres.test.mjs", "tests/publication-entitlements-postgres.test.mjs"], {
    env,
  });
  assert.match(result.stdout, /# pass 2/);
  assert.match(result.stdout, /# skipped 0/);
});

test("reviewed historical PayOS commission preserves 20% snapshot, atomic audit, idempotency and held financial totals", () => {
  testPartnerHistoricalCommission({ sql, asUser, admin, register, review });
});

test("forward policy migration releases only unreversed holds and preserves financial history and reservations", async () => {
  const firstOwner=randomUUID(), secondOwner=randomUUID();
  sql(`insert into auth.users(id) values ('${firstOwner}'),('${secondOwner}')`);
  const first=asUser(firstOwner,register("Immediate withdrawal")), second=asUser(secondOwner,register("Historical payout"));
  asUser(admin,review(first,"approve")); asUser(admin,review(second,"approve"));
  for (const [user,partner] of [[firstOwner,first],[secondOwner,second]]) {
    sql(`insert into public.partner_customers(id,partner_id,bride_name,groom_name) values(gen_random_uuid(),'${partner}','Bride','Groom')`);
    asUser(user,`select public.save_partner_bank_account('${partner}','Example Bank','001234ABC890','ACCOUNT OWNER')`);
  }
  function credit(user,partner,amount,days) {
    const invite=randomUUID(),order=randomUUID(),id=randomUUID(),code=Math.floor(Math.random()*1e12)+1e12;
    sql(`insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
      values('${invite}','${user}','hy-su','Policy fixture','{}','{}');
      insert into public.partner_invitations(invitation_id,partner_id,customer_id)
        select '${invite}','${partner}',id from public.partner_customers where partner_id='${partner}' limit 1;
      insert into public.payment_orders(id,user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
        values('${order}','${user}','${invite}','basic','policy-${invite}',${amount},${code},now()+interval '30 minutes');
      insert into public.partner_commission_ledger(id,payment_order_id,partner_id,source,plan_key,eligible_amount,rate_bps,amount,currency,kind,earned_at)
        values('${id}','${order}','${partner}','direct_sale','basic',${amount},10000,${amount},'VND','credit',now()-interval '${days} days')`);
    return id;
  }
  const held=credit(firstOwner,first,113400,1);
  credit(secondOwner,second,1000000,8);
  const heldSecond=credit(secondOwner,second,400000,1), reversed=credit(secondOwner,second,99000,1);
  asUser(admin,`select public.reverse_partner_commission('${reversed}','Refund before policy change')`);
  const request=(partner,amount,key=randomUUID())=>`select public.create_partner_withdrawal('${partner}',${amount},'${key}')`;
  const paid=asUser(secondOwner,request(second,200000));
  asUser(admin,`select public.admin_transition_partner_withdrawal('${paid}','process')`);
  asUser(admin,`select public.admin_transition_partner_withdrawal('${paid}','paid',null,'POLICY-PAID-001')`);
  const pending=asUser(secondOwner,request(second,200000));
  const snapshot=(table,where)=>sql(`select coalesce(jsonb_agg(to_jsonb(t) order by t.id)::text,'[]') from public.${table} t where ${where}`);
  const paidBefore=snapshot("partner_withdrawals",`id in ('${paid}','${pending}')`);
  const eventsBefore=snapshot("partner_withdrawal_events",`withdrawal_id in ('${paid}','${pending}')`);
  const ledgerBefore=snapshot("partner_commission_ledger",`partner_id in ('${first}','${second}')`);
  const holdBefore=sql(`select jsonb_agg(to_jsonb(h) order by credit_id)::text from public.partner_commission_holds h where credit_id in ('${held}','${heldSecond}','${reversed}')`);
  const read=(user,partner)=>JSON.parse(asUser(user,`select public.read_partner_withdrawals('${partner}')`));
  assert.equal(read(firstOwner,first).balance.available,0);
  assert.equal(read(firstOwner,first).balance.holding,113400);
  sql(readFileSync(new URL("../supabase/migrations/20270104100000_partner_immediate_withdrawals.sql",import.meta.url),"utf8"));
  assert.equal(read(firstOwner,first).balance.available,113400);
  assert.equal(read(firstOwner,first).balance.holding,0);
  assert.deepEqual(read(secondOwner,second).balance,{grossEarned:1499000,reversed:99000,netEarned:1400000,holding:0,available:1000000,reserved:200000,paid:200000});
  assert.equal(sql(`select count(*) from public.partner_commission_hold_releases where credit_id in ('${held}','${heldSecond}')`),"2");
  assert.equal(sql(`select count(*) from public.partner_commission_hold_releases where credit_id='${reversed}'`),"0");
  assert.equal(snapshot("partner_withdrawals",`id in ('${paid}','${pending}')`),paidBefore);
  assert.equal(snapshot("partner_withdrawal_events",`withdrawal_id in ('${paid}','${pending}')`),eventsBefore);
  assert.equal(snapshot("partner_commission_ledger",`partner_id in ('${first}','${second}')`),ledgerBefore);
  assert.equal(sql(`select jsonb_agg(to_jsonb(h) order by credit_id)::text from public.partner_commission_holds h where credit_id in ('${held}','${heldSecond}','${reversed}')`),holdBefore);
  assert.equal(sql(`select previous_settings->>'minimum_amount' from public.partner_withdrawal_policy_changes`),"200000");
  assert.throws(()=>asUser(admin,"select public.set_partner_withdrawal_settings(200000,0,7,5)"),/permission denied/);
  assert.throws(()=>sql("update public.partner_withdrawal_settings set holding_days=7"),/check constraint/);
  assert.throws(()=>sql(`delete from public.partner_commission_hold_releases where credit_id='${held}'`),/immutable/i);
  const key=randomUUID(),full=asUser(firstOwner,request(first,113400,key));
  assert.equal(asUser(firstOwner,request(first,113400,key)),full);
  assert.equal(read(firstOwner,first).balance.available,0);
  asUser(firstOwner,`select public.cancel_partner_withdrawal('${full}','Changed mind')`);
  assert.equal(read(firstOwner,first).balance.available,113400);
  for (const amount of [0,-1,113401]) assert.throws(()=>asUser(firstOwner,request(first,amount)),/Invalid withdrawal|Insufficient/);
  const attempts=await Promise.allSettled([request(first,113400),request(first,113400)].map(query=>
    run(pg.psql,args(`set role authenticated; set request.jwt.claim.sub='${firstOwner}'; ${query}`))));
  assert.equal(attempts.filter(result=>result.status==="fulfilled").length,1);
  const winner=attempts.find(result=>result.status==="fulfilled").value.stdout.trim();
  assert.equal(read(firstOwner,first).balance.reserved,113400);
  asUser(firstOwner,`select public.cancel_partner_withdrawal('${winner}','Race cleanup')`);
  const fresh=credit(firstOwner,first,1,0);
  assert.equal(sql(`select holding_days from public.partner_commission_holds where credit_id='${fresh}'`),"0");
  assert.equal(read(firstOwner,first).balance.available,113401);
  const small=asUser(firstOwner,request(first,1));
  assert.equal(read(firstOwner,first).requests.find(row=>row.id===small).feeAmount,0);
  asUser(firstOwner,`select public.cancel_partner_withdrawal('${small}','Small request verified')`);
  asUser(admin,`select public.reverse_partner_commission('${held}','Refund after policy change')`);
  assert.equal(read(firstOwner,first).balance.available,1);
  asUser(admin,`select public.admin_transition_partner_withdrawal('${pending}','process')`);
  asUser(admin,`select public.reverse_partner_commission('${heldSecond}','Refund during processing')`);
  assert.equal(read(secondOwner,second).requests.find(row=>row.id===pending).reconciliationRequired,true);
  assert.throws(()=>asUser(admin,`select public.admin_transition_partner_withdrawal('${pending}','paid',null,'POLICY-PAID-002')`),/reconciliation acknowledgement/);
  asUser(admin,`select public.admin_transition_partner_withdrawal('${pending}','reject','No transfer',null,false,true)`);
  asUser(admin,review(first,"suspend"));
  assert.throws(()=>asUser(firstOwner,request(first,1)),/owner required/);
  const verification=readFileSync(new URL("../supabase/verification/partner_release_postmigration.sql",import.meta.url),"utf8");
  const checked=await run(pg.psql,args(verification));
  assert.doesNotMatch(checked.stdout+checked.stderr,/FAIL:|NOTICE:\s+FAIL/);
});

test("draft lifecycle migration retains historical rows and counts real publication relationships", () => {
  const seller=randomUUID(),customer=randomUUID(),legacyDraft=randomUUID(),hidden=randomUUID(),multiple=randomUUID();
  sql(`insert into auth.users(id) values ('${seller}')`);
  const partner=asUser(seller,register("Draft lifecycle fixture"));
  asUser(admin,review(partner,"approve"));
  sql(`insert into public.partner_customers(id,partner_id,bride_name,groom_name)
    values('${customer}','${partner}','Bride','Groom');
    insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
    values('${legacyDraft}','${seller}','hy-su','Historic draft','{}','{}'),
      ('${hidden}','${seller}','hy-su','Internal draft','{}','{}'),
      ('${multiple}','${seller}','hy-su','Published source','{}','{}');
    insert into public.partner_invitations(invitation_id,partner_id,customer_id)
    values('${legacyDraft}','${partner}','${customer}'),('${hidden}','${partner}','${customer}'),('${multiple}','${partner}','${customer}');
    insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
    values('${multiple}','${seller}','draft-fixture-one','hy-su','{}','{}','published',now()),
      ('${multiple}','${seller}','draft-fixture-two','hy-su','{}','{}','unpublished',now())`);
  const snapshot=sql(`select jsonb_agg(to_jsonb(p) order by p.id)::text from public.invitation_publications p where invitation_id='${multiple}'`);
  const migration=readFileSync(new URL("../supabase/migrations/20270105100000_explicit_invitation_drafts.sql",import.meta.url),"utf8");
  sql(migration);
  assert.equal(sql(`select count(*) from public.invitations where id in ('${legacyDraft}','${hidden}','${multiple}') and explicitly_saved`),"3");
  sql(`update public.invitations set explicitly_saved=false where id='${hidden}'`);
  const inventory=()=>JSON.parse(asUser(seller,`select public.read_partner_inventory('${partner}')`));
  assert.equal(inventory().counts.directInvitations,3);
  assert.equal(inventory().customerInvitationCounts[customer],3);
  sql(migration);
  assert.equal(sql(`select explicitly_saved from public.invitations where id='${hidden}'`),"f");
  assert.equal(inventory().counts.directInvitations,3);
  assert.equal(sql(`select jsonb_agg(to_jsonb(p) order by p.id)::text from public.invitation_publications p where invitation_id='${multiple}'`),snapshot);
  asUser(seller,`update public.invitations set explicitly_saved=true where id='${hidden}'`);
  assert.equal(inventory().counts.directInvitations,4);
  assert.equal(inventory().customerInvitationCounts[customer],4);
  const created=randomUUID();
  const content=JSON.stringify({version:1,wedding:{id:created,couple:{bride:{},groom:{}}},draft:{}});
  const create=`select public.create_partner_invitation('${partner}','${customer}','${created}','hy-su','${content}'::jsonb,'{}'::jsonb)`;
  assert.equal(asUser(seller,create),created);
  assert.equal(asUser(seller,create),created);
  assert.equal(sql(`select explicitly_saved from public.invitations where id='${created}'`),"f");
  assert.equal(inventory().counts.directInvitations,4);
  asUser(seller,`update public.invitations set explicitly_saved=true where id='${created}'`);
  assert.equal(inventory().customerInvitationCounts[customer],5);
  assert.equal(asUser(seller,create),created);
  assert.equal(sql(`select explicitly_saved from public.invitations where id='${created}'`),"t");
  assert.throws(()=>asUser(other,`select public.read_partner_inventory('${partner}')`),/access denied/);
});

test("receipt migration protects legacy payouts and atomically confirms private receipt-backed payouts", async () => {
  const seller=randomUUID(), invite=randomUUID(), order=randomUUID(), credit=randomUUID();
  sql(`insert into auth.users(id) values ('${seller}')`);
  const partner=asUser(seller,register("Receipt fixture"));
  asUser(admin,review(partner,"approve"));
  sql(`insert into public.partner_customers(id,partner_id,bride_name,groom_name) values(gen_random_uuid(),'${partner}','Bride','Groom');
    insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration) values('${invite}','${seller}','hy-su','Receipt fixture','{}','{}');
    insert into public.partner_invitations(invitation_id,partner_id,customer_id)
      select '${invite}','${partner}',id from public.partner_customers where partner_id='${partner}' limit 1;
    insert into public.payment_orders(id,user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
      values('${order}','${seller}','${invite}','basic','receipt-${invite}',113400,${Math.floor(Math.random()*1e12)+2e12},now()+interval '30 minutes');
    insert into public.partner_commission_ledger(id,payment_order_id,partner_id,source,plan_key,eligible_amount,rate_bps,amount,currency,kind,earned_at)
      values('${credit}','${order}','${partner}','direct_sale','basic',113400,10000,113400,'VND','credit',now())`);
  asUser(seller,`select public.save_partner_bank_account('${partner}','Example Bank','001234ABC890','ACCOUNT OWNER')`);
  const request=asUser(seller,`select public.create_partner_withdrawal('${partner}',100000,'${randomUUID()}')`);
  asUser(admin,`select public.admin_transition_partner_withdrawal('${request}','process')`);
  const legacy=sql(`select id from public.partner_withdrawals where status='paid' and transfer_reference is not null limit 1`);
  const legacyRef=sql(`select transfer_reference from public.partner_withdrawals where id='${legacy}'`);
  sql(readFileSync(new URL("../supabase/migrations/20270106100000_admin_withdrawal_receipts.sql",import.meta.url),"utf8"));
  assert.equal(sql(`select transfer_reference from public.partner_withdrawals where id='${legacy}'`),legacyRef);
  assert.equal(sql(`select public from storage.buckets where id='partner-payout-receipts'`),"f");
  assert.throws(()=>asUser(admin,`select public.admin_transition_partner_withdrawal('${request}','paid',null,'REF-12345')`),/receipt is required/i);
  const path=`${request}/${randomUUID()}.png`;
  const confirm=`select public.confirm_partner_payout_receipt('${request}','${path}','${admin}','Đã chuyển khoản',false,true)`;
  assert.throws(()=>asUser(admin,confirm),/permission denied/i);
  assert.throws(()=>sql(`set role service_role; ${confirm}`),/Receipt upload missing/);
  sql(`insert into storage.objects(bucket_id,name,metadata) values('partner-payout-receipts','${path}','{"size":200}'::jsonb)`);
  const confirmations=await Promise.all(Array.from({length:4},()=>run(pg.psql,args(`set role service_role; ${confirm}`))));
  assert.deepEqual(confirmations.map((result)=>result.stdout.trim()),[request,request,request,request]);
  assert.equal(sql(`set role service_role; ${confirm}`),request);
  assert.equal(sql(`select count(*) from public.partner_withdrawal_events where withdrawal_id='${request}' and to_status='paid'`),"1");
  const balance=JSON.parse(asUser(seller,`select public.read_partner_withdrawals('${partner}')`)).balance;
  assert.equal(balance.available,13400); assert.equal(balance.reserved,0); assert.equal(balance.paid,100000);
  assert.equal(asUser(admin,`select public.admin_payout_receipt('${request}')`),path);
  assert.throws(()=>asUser(seller,`select public.admin_payout_receipt('${request}')`),/Administrator required/);
  assert.equal(asUser(seller,`select count(*) from storage.objects where bucket_id='partner-payout-receipts'`),"0");
  assert.throws(()=>sql(`delete from storage.objects where bucket_id='partner-payout-receipts' and name='${path}'`),/immutable/);
  assert.throws(()=>sql(`update storage.objects set name='other' where bucket_id='partner-payout-receipts' and name='${path}'`),/immutable/);
  assert.throws(()=>sql(`update public.partner_withdrawals set receipt_object='other' where id='${request}'`),/immutable/);
  const another=`${request}/${randomUUID()}.png`;
  sql(`insert into storage.objects(bucket_id,name) values('partner-payout-receipts','${another}')`);
  assert.throws(()=>sql(`set role service_role; select public.confirm_partner_payout_receipt('${request}','${another}','${admin}',null,false,true)`),/Only processing/);
});

test("reunion customers and partner drafts preserve wedding compatibility and isolation", () => {
  const seller = randomUUID(), outsider = randomUUID(), wedding = randomUUID(), reunion = randomUUID();
  const invitation = randomUUID(), weddingInvitation = randomUUID();
  sql(`insert into auth.users(id) values ('${seller}'),('${outsider}')`);
  const partner = asUser(seller, register("Reunion compatibility fixture"));
  const other = asUser(outsider, register("Other reunion fixture"));
  asUser(admin, review(partner, "approve"));
  asUser(admin, review(other, "approve"));
  asUser(seller, `select public.save_partner_customer('${partner}','${wedding}','Bride','Groom',null,null,null,'',false,true)`);
  sql(readFileSync(new URL("../supabase/migrations/20270107100000_partner_reunion_customers.sql", import.meta.url), "utf8"));
  assert.equal(sql(`select customer_type || '|' || bride_name || '|' || groom_name from public.partner_customers where id='${wedding}'`), "wedding|Bride|Groom");
  const save = `select public.save_reunion_partner_customer('${partner}','${reunion}','Class committee',null,null,'',false,true)`;
  asUser(seller, save);
  asUser(seller, save);
  assert.equal(sql(`select customer_type || '|' || organizer_name from public.partner_customers where id='${reunion}'`), "reunion|Class committee");
  assert.throws(() => asUser(outsider, save), /owner required/);
  assert.throws(() => asUser(outsider, `select public.save_reunion_partner_customer('${other}','${reunion}','Other',null,null,'',false,false)`), /Customer not found/);
  assert.throws(() => sql(`update public.partner_customers set organizer_name='' where id='${reunion}'`), /check constraint/);
  assert.throws(() => sql(`update public.partner_customers set bride_name='Fake' where id='${reunion}'`), /check constraint/);

  const reunionContent = JSON.stringify({ version: 1, reunion: { version: 1, organizerName: "untrusted", className: "12A" } });
  const create = `select public.create_partner_invitation('${partner}','${reunion}','${invitation}','the-reunion','${reunionContent}'::jsonb,'{}'::jsonb)`;
  assert.equal(asUser(seller, create), invitation);
  assert.equal(asUser(seller, create), invitation);
  assert.equal(sql(`select content#>>'{reunion,organizerName}' from public.invitations where id='${invitation}'`), "Class committee");
  assert.equal(sql(`select explicitly_saved from public.invitations where id='${invitation}'`), "f");
  assert.throws(() => asUser(seller, `select public.create_partner_invitation('${partner}','${wedding}','${invitation}','the-reunion','${reunionContent}','{}')`), /identity conflict/);
  assert.throws(() => asUser(seller, `select public.create_partner_invitation('${partner}','${reunion}','${randomUUID()}','hy-su','${reunionContent}','{}')`), /Invalid reunion/);
  const weddingContent = JSON.stringify({ version: 1, wedding: { id: weddingInvitation, couple: { bride: {}, groom: {} } }, draft: {} });
  asUser(seller, `select public.create_partner_invitation('${partner}','${wedding}','${weddingInvitation}','hy-su','${weddingContent}','{}')`);
  assert.equal(sql(`select content#>>'{wedding,couple,bride,name}' from public.invitations where id='${weddingInvitation}'`), "Bride");
  assert.equal(asUser(outsider, `select count(*) from public.partner_customers where id='${reunion}'`), "0");
  asUser(admin, review(partner, "suspend"));
  assert.throws(() => asUser(seller, save), /owner required/);
});
