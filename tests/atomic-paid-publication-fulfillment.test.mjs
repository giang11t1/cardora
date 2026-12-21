import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const owner = "11111111-1111-4111-8111-111111111111";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherInvitation = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const fixtureTemplate = (id, slug, plan = "premium", options = {}) => {
  const paymentId = options.paymentId ?? crypto.randomUUID();
  const operationId = options.operationId ?? crypto.randomUUID();
  const assetId = options.assetId ?? randomUUID();
  const assetKey = options.assetKey ?? `local-image:${assetId}`;
  const assetPath = options.assetPath ?? `${owner}/${invitation}/${assetId}.jpg`;
  const assetMap = options.assets === false ? {} : { [assetKey]: assetPath };
  const content = {
    id: invitation,
    owner_id: owner,
    template_id: "hy-su",
    title: `Snapshot ${slug}`,
    content: { wedding: { couple: { bride: { name: `Bride ${slug}` }, groom: { name: `Groom ${slug}` } } } },
    theme_configuration: { color: `theme-${slug}` },
  };
  const snapshot = {
    version: 1,
    title: content.title,
    content: {
      wedding: { couple: { bride: { name: `Bride ${slug}` }, groom: { name: `Groom ${slug}` } } },
      gallery: assetMap[assetKey] ? [`storage://${assetPath}`] : [],
    },
    theme_configuration: { color: `theme-${slug}` },
  };
  const expires = options.expired ? "clock_timestamp() - interval '1 second'" : "clock_timestamp() + interval '30 minutes'";
  return {
    operationId, paymentId, assetKey, assetPath, assetMap, content, snapshot,
    sql: `insert into public.pending_publication_operations
      (id,invitation_id,owner_id,slug,plan_key,content_snapshot,theme_snapshot,asset_map,payment_order_id,expires_at,assets_protected_at)
      values ('${operationId}','${invitation}','${owner}','${slug}','${plan}',${j(content)},${j(content.theme_configuration)},
        ${j(assetMap)},'${paymentId}',${expires},clock_timestamp());
      insert into public.payment_orders
        (id,invitation_id,user_id,wedding_slug,plan_key,amount,currency,status,paid_at,provider,provider_payment_link_id)
        values ('${paymentId}','${invitation}','${owner}','${slug}','${plan}',
          ${options.amount ?? price[plan]},'VND','paid',clock_timestamp(),'payos','link-${paymentId}');
      insert into public.payment_events(payment_order_id,event_type) values ('${paymentId}','payment.verified');
      ${assetMap[assetKey] ? `insert into storage.objects(id,bucket_id,name,owner_id,metadata)
        values (gen_random_uuid(),'invitation-assets','${assetPath}','${owner}','{"size":"5"}');
        insert into public.invitation_asset_identities
          (owner_id,invitation_id,asset_key,bucket_id,object_name,object_id,status,verified_at,verified_size,verified_sha256)
          select '${owner}','${invitation}','${assetKey}','invitation-assets','${assetPath}',o.id,'ready',
            clock_timestamp(),5,repeat('a',64)
          from storage.objects o where o.bucket_id='invitation-assets' and o.name='${assetPath}';` : ""}`
  };
};
const price = { basic: 129000, premium: 249000, luxury: 349000 };
const j = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
let pg;
const args = (query) => ["-X", "-qAt", "-v", "ON_ERROR_STOP=1",
  "-h", pg.socket, "-p", String(pg.port), "-U", "postgres", "-d", "postgres", "-c", query];
const sql = (query) => execFileSync(pg.psql, args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const service = (query) => sql(`set role service_role; ${query}`);
const fulfill = (fixture, { paymentId = fixture.paymentId, snapshot = fixture.snapshot, paths = Object.values(fixture.assetMap) } = {}) =>
  `select public.fulfill_pending_paid_publication('${fixture.operationId}','${paymentId}',${j(snapshot)},array[${paths.map((path) => `'${path}'`).join(",")}]::text[])`;
const functionDefinition = (file, signature) => {
  const text = readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8");
  const start = text.indexOf(signature);
  assert.notEqual(start, -1, `Missing ${signature} in ${file}`);
  const end = text.indexOf("$$;", start);
  assert.notEqual(end, -1, `Incomplete function ${signature}`);
  return `${text.slice(start, end + 3)};`;
};

before(() => {
  const bindir = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join("/tmp", "cardora-paid-"));
  const socket = join(dir, "s");
  mkdirSync(socket);
  pg = { dir, socket, port: 55000 + process.pid % 9000, ctl: join(bindir, "pg_ctl"), psql: join(bindir, "psql") };
  execFileSync(join(bindir, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-locale"], { stdio: "ignore" });
  try {
    execFileSync(pg.ctl, ["-D", join(dir, "data"), "-l", join(dir, "log"), "-o", `-k ${socket} -p ${pg.port} -c listen_addresses=''`, "-w", "start"], { stdio: "pipe" });
  } catch (error) {
    throw new Error(`${error.message}\n${readFileSync(join(dir, "log"), "utf8")}`, { cause: error });
  }
  pg.started = true;
  sql(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create function auth.role() returns text language sql as $$ select current_setting('role',true) $$;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table public.invitations(
      id uuid primary key,owner_id uuid not null,template_id text not null,published_template_id text,
      wedding_slug text,status text,published_at timestamptz,published_snapshot jsonb,content jsonb,
      updated_at timestamptz default now(),unique(id,owner_id));
    create table public.invitation_publications(
      id uuid primary key,invitation_id uuid not null,owner_id uuid not null,slug text not null unique,
      bride_name text,groom_name text,template_id text not null,published_snapshot jsonb not null,
      theme_configuration jsonb not null,asset_paths text[] not null,status text not null,legacy boolean not null,
      created_at timestamptz default now(),published_at timestamptz not null,updated_at timestamptz not null default now(),
      expires_at timestamptz,unique(id,invitation_id,owner_id),unique(id,invitation_id),
      unique(id,invitation_id,owner_id,slug),
      foreign key(invitation_id,owner_id) references public.invitations(id,owner_id));
    create table public.pending_publication_operations(
      id uuid primary key,invitation_id uuid not null,owner_id uuid not null,slug text not null,plan_key text not null,
      content_snapshot jsonb not null,theme_snapshot jsonb not null,asset_map jsonb not null,
      status text not null default 'reserved',created_at timestamptz default now(),expires_at timestamptz not null,
      payment_order_id uuid unique,publication_id uuid,assets_protected_at timestamptz,
      unique(id,invitation_id,owner_id,slug),
      foreign key(invitation_id,owner_id) references public.invitations(id,owner_id),
      check ((status='consumed')=(publication_id is not null)));
    alter table public.pending_publication_operations add constraint pending_publication_result_fk
      foreign key(publication_id,invitation_id,owner_id,slug)
      references public.invitation_publications(id,invitation_id,owner_id,slug) deferrable initially deferred;
    create table public.payment_orders(
      id uuid primary key,invitation_id uuid not null,user_id uuid not null,wedding_slug text not null,
      plan_key text not null,amount integer not null,currency text not null,status text not null,
      paid_at timestamptz,provider text,provider_payment_link_id text,fulfillment_status text default 'pending',
      fulfilled_at timestamptz,publication_id uuid,upgrade_from_plan text,
      foreign key(publication_id,invitation_id,user_id) references public.invitation_publications(id,invitation_id,owner_id));
    create table public.payment_events(payment_order_id uuid not null,event_type text not null);
    create table public.payment_fulfillment_attempts(
      token uuid primary key default gen_random_uuid(),payment_order_id uuid not null,status text not null,
      lease_expires_at timestamptz not null,finished_at timestamptz,failure_code text);
    create table public.invitation_publication_entitlements(
      publication_id uuid not null,owner_id uuid not null,invitation_id uuid not null,source text not null,
      package_id text not null,status text not null,expires_at timestamptz not null,
      unique(publication_id,source));
    create table public.invitation_asset_identities(
      owner_id uuid,invitation_id uuid,asset_key text,bucket_id text,object_name text,object_id uuid,
      status text,verified_at timestamptz,verified_size bigint,verified_sha256 text);
    create table storage.objects(id uuid,bucket_id text,name text,owner_id text,metadata jsonb);
    create table public.invitation_asset_deletion_claims(bucket_id text,object_name text,object_id uuid);
    create table public.pending_publication_assets(operation_id uuid,object_name text);
    create table public.payment_preparations(
      invitation_id uuid,user_id uuid,wedding_slug text,status text,expires_at timestamptz,payment_order_id uuid);
    create function public.lock_wedding_slug(candidate text) returns void language sql as $$
      select pg_advisory_xact_lock(hashtextextended('cardora:wedding-slug:' || candidate,0)) $$;
    create function public.snapshot_storage_paths(document jsonb) returns setof text
    language plpgsql as $$
    declare child jsonb;
    begin
      if jsonb_typeof(document)='string' and document#>>'{}' like 'storage://%' then
        return next substr(document#>>'{}',11);
      elsif jsonb_typeof(document)='array' then
        for child in select value from jsonb_array_elements(document) loop return query select * from public.snapshot_storage_paths(child); end loop;
      elsif jsonb_typeof(document)='object' then
        for child in select value from jsonb_each(document) loop return query select * from public.snapshot_storage_paths(child); end loop;
      end if;
    end $$;
    create function public.pending_publication_assets_ready_before_verification(p_operation uuid,p_owner uuid)
      returns boolean language sql as $$
      select exists(select 1 from public.pending_publication_operations op
        where op.id=p_operation and op.owner_id=p_owner and op.status='reserved'
          and op.assets_protected_at is not null)
    $$;
    create function public.paid_entitlement_unexpired(p_status text,p_expiration timestamptz,p_now timestamptz)
      returns boolean language sql as $$ select p_status='active' and p_expiration>p_now $$;
    insert into public.invitations(id,owner_id,template_id,status) values
      ('${invitation}','${owner}','hy-su','draft'),
      ('${otherInvitation}','${owner}','the-eternity','draft');`);
  sql(functionDefinition("20261219150000_atomic_publication_slug_transition.sql", "create function public.consume_pending_publication_slug("));
  const guard = functionDefinition("20261219130000_publication_scoped_entitlements.sql", "create or replace function public.guard_payment_fulfillment_completion()");
  sql(`${guard}
    create trigger payment_orders_guard_fulfillment_completion
      before update of fulfillment_status,publication_id,invitation_id,user_id,plan_key,wedding_slug
      on public.payment_orders for each row execute function public.guard_payment_fulfillment_completion();`);
  const migration = readFileSync(new URL("../supabase/migrations/20261220110000_atomic_paid_publication_fulfillment.sql", import.meta.url), "utf8");
  sql(migration);
});

after(() => {
  if (!pg) return;
  if (pg.started) execFileSync(pg.ctl, ["-D", join(pg.dir, "data"), "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(pg.dir, { recursive: true, force: true });
});

test("one source invitation receives two independent paid publications and replays idempotently", () => {
  const first = fixtureTemplate("unused", "first-publication");
  const second = fixtureTemplate("unused", "second-publication", "luxury", {
    assetId: randomUUID(),
  });
  sql(`${first.sql}; ${second.sql}`);
  const firstResult = JSON.parse(service(fulfill(first)));
  const secondResult = JSON.parse(service(fulfill(second)));
  assert.notEqual(firstResult.publication_id, secondResult.publication_id);
  assert.equal(firstResult.slug, "first-publication");
  assert.equal(secondResult.slug, "second-publication");
  assert.equal(sql(`select count(*) from public.invitation_publications
    where invitation_id='${invitation}' and owner_id='${owner}' and not legacy`), "2");
  assert.equal(sql(`select count(distinct publication_id) from public.invitation_publication_entitlements
    where invitation_id='${invitation}' and source='payment'`), "2");
  assert.equal(sql(`select count(distinct publication_id) from public.payment_orders
    where invitation_id='${invitation}' and fulfillment_status='completed'`), "2");
  assert.deepEqual(JSON.parse(sql(`select json_agg(json_build_object('slug',p.slug,'plan',e.package_id,
    'payment_id',o.id) order by p.slug)
    from public.invitation_publications p
    join public.invitation_publication_entitlements e on e.publication_id=p.id
    join public.payment_orders o on o.publication_id=p.id where p.invitation_id='${invitation}'`)), [
    { slug: "first-publication", plan: "premium", payment_id: first.paymentId },
    { slug: "second-publication", plan: "luxury", payment_id: second.paymentId },
  ]);
  assert.deepEqual(JSON.parse(sql(`select json_agg(json_build_object('slug',slug,'title',published_snapshot->>'title',
    'asset_paths',asset_paths) order by slug) from public.invitation_publications where invitation_id='${invitation}'`)), [
    { slug: "first-publication", title: "Snapshot first-publication", asset_paths: [first.assetPath] },
    { slug: "second-publication", title: "Snapshot second-publication", asset_paths: [second.assetPath] },
  ]);
  const replay = JSON.parse(service(fulfill(first)));
  assert.equal(replay.publication_id, firstResult.publication_id);
  assert.equal(replay.replayed, true);
  sql(`update public.invitations set template_id='changed',status='draft',content='{"edited":true}' where id='${invitation}'`);
  assert.equal(sql(`select count(*) from public.invitation_publications
    where invitation_id='${invitation}' and published_snapshot->>'title' like 'Snapshot %'`), "2");
});

test("invalid payment, association, reservation, and asset state fail without publication mutations", () => {
  const fixtures = [
    fixtureTemplate("unused", "unverified-payment", "premium", { verified: false }),
    fixtureTemplate("unused", "wrong-amount", "premium", { amount: 99 }),
    fixtureTemplate("unused", "expired-reservation", "basic", { expired: true }),
    fixtureTemplate("unused", "unverified-asset", "premium", { verifiedAsset: false }),
    fixtureTemplate("unused", "claimed-asset", "premium", { claimed: true }),
    fixtureTemplate("unused", "wrong-owner"),
  ];
  for (const fixture of fixtures) {
    let setup = fixture.sql;
    if (fixture === fixtures[0]) setup = setup.replace(
      `insert into public.payment_events(payment_order_id,event_type) values ('${fixture.paymentId}','payment.verified');`, "");
    if (fixture === fixtures[3]) setup = setup.replace("clock_timestamp(),5,repeat('a',64)", "null,null,null");
    if (fixture === fixtures[4]) setup += `; insert into public.invitation_asset_deletion_claims values
      ('invitation-assets','${fixture.assetPath}',(select id from storage.objects where name='${fixture.assetPath}'))`;
    if (fixture === fixtures[5]) setup = setup.replace(
      `insert into public.payment_events(payment_order_id,event_type) values ('${fixture.paymentId}','payment.verified');`,
      `insert into public.payment_events(payment_order_id,event_type) values ('${fixture.paymentId}','payment.verified');
       update public.payment_orders set user_id='22222222-2222-4222-8222-222222222222' where id='${fixture.paymentId}';`);
    sql(setup);
  }
  assert.throws(() => service(fulfill(fixtures[0])));
  assert.throws(() => service(fulfill(fixtures[1])));
  assert.throws(() => service(fulfill(fixtures[2])));
  assert.throws(() => service(fulfill(fixtures[3])));
  assert.throws(() => service(fulfill(fixtures[4])));
  assert.throws(() => service(fulfill(fixtures[5])));
  const valid = fixtureTemplate("unused", "wrong-associated-order");
  const other = fixtureTemplate("unused", "other-order");
  sql(`${valid.sql}; ${other.sql}`);
  assert.throws(() => service(fulfill(valid, { paymentId: other.paymentId })));
  const mismatchedSnapshot = { ...valid.snapshot, title: "Not the reserved snapshot" };
  assert.throws(() => service(fulfill(valid, { snapshot: mismatchedSnapshot })));
  const counts = JSON.parse(sql(`select json_build_object(
    'publications',(select count(*) from public.invitation_publications where slug in
      ('unverified-payment','wrong-amount','expired-reservation','unverified-asset','claimed-asset','wrong-owner','wrong-associated-order','other-order')),
    'entitlements',(select count(*) from public.invitation_publication_entitlements e
      join public.invitation_publications p on p.id=e.publication_id where p.slug in
      ('unverified-payment','wrong-amount','expired-reservation','unverified-asset','claimed-asset','wrong-owner','wrong-associated-order','other-order')),
    'completed',(select count(*) from public.payment_orders where id in
      ('${fixtures[0].paymentId}','${fixtures[1].paymentId}','${fixtures[2].paymentId}','${fixtures[3].paymentId}',
       '${fixtures[4].paymentId}','${fixtures[5].paymentId}','${valid.paymentId}','${other.paymentId}') and fulfillment_status='completed'))`));
  assert.equal(counts.publications, 0);
  assert.equal(counts.entitlements, 0);
  assert.equal(counts.completed, 0);
});

test("conflicting slugs and reused orders are rejected; rollback retains retryable pending state", () => {
  const conflict = fixtureTemplate("unused", "conflict-slug", "basic");
  sql(`${conflict.sql};
    insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,
      theme_configuration,asset_paths,status,legacy,published_at,updated_at)
      values (gen_random_uuid(),'${otherInvitation}','${owner}','conflict-slug','hy-su','{}','{}','{}','published',false,now(),now())`);
  assert.throws(() => service(fulfill(conflict)));

  const one = fixtureTemplate("unused", "reuse-one", "basic");
  const two = fixtureTemplate("unused", "reuse-two", "basic");
  sql(`${one.sql}; ${two.sql}`);
  assert.throws(() => sql(`update public.pending_publication_operations set payment_order_id='${one.paymentId}' where id='${two.operationId}'`));
  assert.throws(() => service(fulfill(two, { paymentId: one.paymentId })));

  const rollback = fixtureTemplate("unused", "rollback-slug");
  sql(`${rollback.sql};
    create function public.fail_completion_for_test() returns trigger language plpgsql as $$
      begin if new.wedding_slug='rollback-slug' then raise exception 'simulated completion failure'; end if; return new; end $$;
    create trigger fail_completion_for_test before update of fulfillment_status on public.payment_orders
      for each row execute function public.fail_completion_for_test()`);
  assert.throws(() => service(fulfill(rollback)));
  assert.equal(sql(`select status from public.pending_publication_operations where id='${rollback.operationId}'`), "reserved");
  assert.equal(sql(`select count(*) from public.invitation_publications where slug='rollback-slug'`), "0");
  assert.equal(sql(`select count(*) from public.invitation_publication_entitlements e
    join public.invitation_publications p on p.id=e.publication_id where p.slug='rollback-slug'`), "0");
  assert.equal(sql(`select fulfillment_status from public.payment_orders where id='${rollback.paymentId}'`), "pending");
});

test("concurrent fulfillment creates one publication and only the service role can execute", async () => {
  const fixture = fixtureTemplate("unused", "concurrent-publication");
  sql(fixture.sql);
  const results = await Promise.all([
    exec(pg.psql, args(`set role service_role; ${fulfill(fixture)}`)),
    exec(pg.psql, args(`set role service_role; ${fulfill(fixture)}`)),
  ]);
  const outcomes = results.map((result) => JSON.parse(result.stdout.trim()));
  assert.equal(outcomes.filter((result) => result.replayed).length, 1);
  assert.equal(sql(`select count(*) from public.invitation_publications where slug='concurrent-publication'`), "1");
  assert.throws(() => sql(`set role authenticated; ${fulfill(fixture)}`));
  assert.throws(() => sql(`set role anon; ${fulfill(fixture)}`));
});

test("the existing completion guard continues to accept legacy publication fulfillment", () => {
  sql(`update public.invitations set status='published',wedding_slug='legacy-slug',
      published_at=clock_timestamp(),published_snapshot='{"legacy":true}'
      where id='${otherInvitation}';
    insert into public.payment_orders(id,invitation_id,user_id,wedding_slug,plan_key,amount,currency,status,
      paid_at,provider,provider_payment_link_id)
      values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','${otherInvitation}','${owner}','legacy-slug',
        'basic',129000,'VND','paid',clock_timestamp(),'payos','legacy-link');
    insert into public.payment_fulfillment_attempts(payment_order_id,status,lease_expires_at,finished_at)
      values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','completed',clock_timestamp(),clock_timestamp());
    update public.payment_orders set fulfillment_status='completed',fulfilled_at=clock_timestamp()
      where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'`);
  assert.equal(sql(`select fulfillment_status from public.payment_orders
    where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'`), "completed");
});

test("verified paid reservations can recover after their deadline without weakening payment checks", () => {
  sql(readFileSync(new URL("../supabase/migrations/20261223100000_recover_paid_publication_after_expiry.sql", import.meta.url), "utf8"));
  sql(`create or replace function public.pending_publication_assets_ready_before_verification(p_operation uuid,p_owner uuid)
    returns boolean language sql stable security definer set search_path='' as $$
      select public.pending_publication_assets_ready_before_identity(p_operation,p_owner)
    $$`);
  const fixture = fixtureTemplate("unused", "delayed-paid-recovery", "luxury", { expired: true, assets: false });
  sql(fixture.sql);
  assert.equal(sql(`select public.pending_publication_assets_ready_before_identity('${fixture.operationId}','${owner}')`), "t");
  const result = JSON.parse(service(fulfill(fixture)));
  assert.equal(result.slug, "delayed-paid-recovery");
  assert.equal(JSON.parse(service(fulfill(fixture))).publication_id, result.publication_id);
  assert.equal(sql(`select count(*) from public.invitation_publications where slug='delayed-paid-recovery'`), "1");
  const unverified = fixtureTemplate("unused", "delayed-unverified", "basic", { expired: true, assets: false });
  sql(unverified.sql.replace(`insert into public.payment_events(payment_order_id,event_type) values ('${unverified.paymentId}','payment.verified');`, ""));
  assert.equal(sql(`select public.pending_publication_assets_ready_before_identity('${unverified.operationId}','${owner}')`), "f");
  assert.throws(() => service(fulfill(unverified)));
  const reconciled = fixtureTemplate("unused", "delayed-reconciliation", "basic", { expired: true, assets: false });
  sql(`${reconciled.sql} insert into public.payment_events values ('${reconciled.paymentId}','payment.reconciliation');`);
  assert.equal(sql(`select public.pending_publication_assets_ready_before_identity('${reconciled.operationId}','${owner}')`), "f");
  assert.throws(() => service(fulfill(reconciled)));
});

test("the order-specific diagnostic query is read-only and matches the migrated schema", () => {
  sql(`alter table public.payment_orders add column provider_order_code bigint;
    alter table public.invitation_publication_entitlements add column created_at timestamptz default now();`);
  const diagnostic = readFileSync(new URL("../scripts/payment-publication-diagnostic.sql", import.meta.url), "utf8");
  assert.equal(sql(`begin read only; ${diagnostic}\n commit;`), "");
});

test("the fulfillment migration creates two independently paid publications on disposable Supabase", (t) => {
  const url = process.env.CARDORA_ENTITLEMENT_TEST_DATABASE_URL;
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname), "A disposable local database is required");
  const user = randomUUID();
  const invitationId = randomUUID();
  const paymentA = randomUUID();
  const paymentB = randomUUID();
  const orderCodeA = Math.floor(10000000 + Math.random() * 80000000);
  const orderCodeB = orderCodeA + 1;
  const slugA = `integration-${randomUUID().slice(0, 8)}-a`;
  const slugB = `integration-${randomUUID().slice(0, 8)}-b`;
  const cloudSnapshot = (title, bride, groom) => ({
    id: invitationId, owner_id: user, template_id: "hy-su", title,
    content: { wedding: { couple: { bride: { name: bride }, groom: { name: groom } } } },
    theme_configuration: { color: "saved" },
  });
  const publishedSnapshot = (title, bride, groom) => ({
    version: 1, title,
    content: { wedding: { couple: { bride: { name: bride }, groom: { name: groom } } } },
    theme_configuration: { color: "saved" },
  });
  const setupOperation = (paymentId, orderCode, slug, title, bride, groom) => `
    select public.prepare_pending_publication('${invitationId}','${user}','${slug}','premium',
      ${j(cloudSnapshot(title, bride, groom))},'{"color":"saved"}'::jsonb,'{}'::jsonb,
      (select updated_at from public.invitations where id='${invitationId}'));
    insert into public.payment_orders(id,user_id,invitation_id,wedding_slug,plan_key,amount,provider_order_code,
      provider_payment_link_id,status,expires_at)
      values ('${paymentId}','${user}','${invitationId}','${slug}','premium',249000,${orderCode},
        'integration-${orderCode}','pending',clock_timestamp()+interval '1 hour');
    select public.attach_pending_publication_order(
      (select id from public.pending_publication_operations where slug='${slug}'),
      '${user}','${paymentId}');
    select public.record_verified_payment(${orderCode},'integration-${orderCode}',249000,clock_timestamp(),
      'integration-verified-${orderCode}');
  `;
  const result = execFileSync("psql", [url, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    encoding: "utf8",
    input: `
begin;
insert into auth.users(id) values ('${user}');
insert into public.invitations(id,owner_id,template_id,title,content)
  values ('${invitationId}','${user}','hy-su','Mutable source','{}');
set local role service_role;
set local request.jwt.claim.role = 'service_role';
select public.prepare_pending_publication('${invitationId}','${user}','${slugA}','premium',
  ${j(cloudSnapshot("Snapshot A", "Bride A", "Groom A"))},'{"color":"saved"}'::jsonb,'{}'::jsonb,
  (select updated_at from public.invitations where id='${invitationId}'));
insert into public.payment_orders(id,user_id,invitation_id,wedding_slug,plan_key,amount,provider_order_code,
  provider_payment_link_id,status,expires_at)
  values ('${paymentA}','${user}','${invitationId}','${slugA}','premium',249000,${orderCodeA},
    'integration-${orderCodeA}','pending',clock_timestamp()+interval '1 hour');
select public.attach_pending_publication_order(
  (select id from public.pending_publication_operations where slug='${slugA}'),'${user}','${paymentA}');
select public.record_verified_payment(${orderCodeA},'integration-${orderCodeA}',249000,clock_timestamp(),
  'integration-verified-${orderCodeA}');
select public.fulfill_pending_paid_publication(
  (select id from public.pending_publication_operations where slug='${slugA}'),
  '${paymentA}',${j(publishedSnapshot("Snapshot A", "Bride A", "Groom A"))},array[]::text[]);
${setupOperation(paymentB, orderCodeB, slugB, "Snapshot B", "Bride B", "Groom B")}
select public.fulfill_pending_paid_publication(
  (select id from public.pending_publication_operations where slug='${slugB}'),
  '${paymentB}',${j(publishedSnapshot("Snapshot B", "Bride B", "Groom B"))},array[]::text[]);
update public.invitations set title='Edited later',content='{"edited":true}' where id='${invitationId}';
do $$
begin
  if (select count(*) from public.invitation_publications where invitation_id='${invitationId}' and not legacy) <> 2
    or (select count(distinct slug) from public.invitation_publications where invitation_id='${invitationId}' and not legacy) <> 2
    or (select count(*) from public.payment_orders where invitation_id='${invitationId}'
      and fulfillment_status='completed' and publication_id is not null) <> 2
    or (select count(*) from public.invitation_publication_entitlements
      where invitation_id='${invitationId}' and publication_id is not null and source='payment') <> 2
    or not exists (select 1 from public.invitation_publications
      where invitation_id='${invitationId}' and slug='${slugA}'
        and published_snapshot->>'title'='Snapshot A' and bride_name='Bride A' and groom_name='Groom A')
    or not exists (select 1 from public.invitation_publications
      where invitation_id='${invitationId}' and slug='${slugB}'
        and published_snapshot->>'title'='Snapshot B' and bride_name='Bride B' and groom_name='Groom B') then
    raise exception 'independent publication fulfillment assertion failed';
  end if;
end $$;
rollback;
select 'ok';
`,
  });
  assert.equal(result.trim().split("\n").at(-1), "ok");
});
