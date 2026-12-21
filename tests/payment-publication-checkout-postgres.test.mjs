import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";

const databaseUrl = process.env.CARDORA_PAYMENT_TEST_DATABASE_URL;
const uuid = () => randomUUID();
const quoteJson = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;

function sql(input) {
  return execFileSync("psql", [databaseUrl, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], { input, encoding: "utf8" }).trim();
}

function asyncSql(input) {
  return new Promise((resolve, reject) => {
    const child = spawn("psql", [databaseUrl, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr)));
    child.stdin.end(input);
  });
}

test("publication checkout and upgrade operations are atomic, idempotent, and safely cancellable", async (t) => {
  if (!databaseUrl) return t.skip("Set CARDORA_PAYMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(databaseUrl).hostname),
    "payment checkout integration tests may only use a local disposable database");

  const owner = uuid();
  const invitation = uuid();
  const orderId = uuid();
  const publication = uuid();
  const upgradeSlug = `upgrade-${uuid().slice(0, 8)}`;
  const slug = `payment-${uuid().slice(0, 8)}`;
  const providerCode = Math.floor(10000000000000 + Math.random() * 80000000000000);
  const upgradeCode = providerCode + 1;
  const snapshot = {
    id: invitation, owner_id: owner, template_id: "hy-su", title: "Payment fixture",
    content: { wedding: { couple: { bride: { name: "Bride" }, groom: { name: "Groom" } } }, draft: {} },
    theme_configuration: {},
  };
  const setup = `
begin;
set local request.jwt.claim.role = 'service_role';
insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at)
  values ('${owner}','authenticated','authenticated','${owner}@example.test','',clock_timestamp());
insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
  values ('${invitation}','${owner}','hy-su','Payment fixture',${quoteJson(snapshot.content)},'{}');
do $$
declare op uuid;
begin
  op := public.prepare_pending_publication(
    '${invitation}','${owner}','${slug}','premium',${quoteJson(snapshot)},'{}','{}',
    (select updated_at from public.invitations where id='${invitation}')
  );
  perform public.create_pending_publication_payment_order(op,'${owner}',${providerCode});
end $$;
commit;
select id from public.pending_publication_operations where invitation_id='${invitation}' and slug='${slug}';
`;
  const operation = sql(setup);
  t.after(() => {
    sql(`begin;
      delete from public.pending_publication_operations where invitation_id='${invitation}';
      delete from public.payment_events where payment_order_id in
        (select id from public.payment_orders where invitation_id='${invitation}');
      delete from public.payment_fulfillment_attempts where payment_order_id in
        (select id from public.payment_orders where invitation_id='${invitation}');
      delete from public.payment_orders where invitation_id='${invitation}';
      delete from public.invitation_publication_entitlements where invitation_id='${invitation}';
      delete from public.invitation_publications where invitation_id='${invitation}';
      delete from public.invitations where id='${invitation}';
      delete from auth.users where id='${owner}';
    commit;`);
  });
  assert.ok(operation);
  const preparationReplay = sql(`
    set request.jwt.claim.role='service_role';
    select public.prepare_pending_publication(
      '${invitation}','${owner}','${slug}','premium',${quoteJson(snapshot)},'{}','{}',
      (select updated_at from public.invitations where id='${invitation}')
    );
  `);
  assert.equal(preparationReplay, operation, "retrying an identical pending operation must reuse its reservation");
  const bilingual = { ...snapshot, bilingual: true };
  sql(`
    set request.jwt.claim.role='service_role';
    do $$
    begin
      begin
        perform public.prepare_pending_publication(
          '${invitation}','${owner}','${slug}-bilingual','premium',${quoteJson(bilingual)},'{}','{}',
          (select updated_at from public.invitations where id='${invitation}')
        );
        raise exception 'non-Luxury bilingual operation was accepted';
      exception when check_violation then null;
      end;
    end $$;
  `);

  const createA = asyncSql(`set request.jwt.claim.role='service_role';
    select public.create_pending_publication_payment_order('${operation}','${owner}',${providerCode + 2});`);
  const createB = asyncSql(`set request.jwt.claim.role='service_role';
    select public.create_pending_publication_payment_order('${operation}','${owner}',${providerCode + 3});`);
  const duplicateClaims = await Promise.all([createA, createB]);
  const ids = duplicateClaims.map((value) => JSON.parse(value).order_id);
  assert.equal(ids[0], ids[1], "concurrent checkout retries must return the same order");
  assert.equal(JSON.parse(duplicateClaims[0]).created || JSON.parse(duplicateClaims[1]).created, false);

  const linkResult = sql(`
    set request.jwt.claim.role='service_role';
    select public.store_prepared_payment_link('${JSON.parse(duplicateClaims[0]).order_id}','${owner}',
      'link-${orderId}','https://pay.payos.vn/${orderId}','qr-${orderId}',
      (select expires_at from public.payment_orders where id='${JSON.parse(duplicateClaims[0]).order_id}'));
    select case when ${providerCode} > 0 then 'stored' end;
  `);
  assert.equal(linkResult, "stored");

  const cancellation = sql(`
    set request.jwt.claim.role='service_role';
    select status from public.cancel_verified_payment_order(
      '${JSON.parse(duplicateClaims[0]).order_id}','${owner}',${providerCode},'link-${orderId}',249000,
      'CANCELLED',0,'cancel-${orderId}');
    select status from public.pending_publication_operations where id='${operation}';
  `);
  assert.equal(cancellation.split("\n").join(","), "cancelled,released");

  const reused = sql(`
    set request.jwt.claim.role='service_role';
    select public.prepare_pending_publication(
      '${invitation}','${owner}','${slug}','premium',${quoteJson(snapshot)},'{}','{}',
      (select updated_at from public.invitations where id='${invitation}')
    );
  `);
  assert.notEqual(reused, operation, "a verified zero-payment cancellation releases the slug reservation");

  const upgradeFixture = sql(`
    set request.jwt.claim.role='service_role';
    insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,
      theme_configuration,asset_paths,status,legacy,published_at,expires_at)
    values ('${publication}','${invitation}','${owner}','${upgradeSlug}','hy-su',${quoteJson(snapshot)},
      '{}','{}','published',false,clock_timestamp(),clock_timestamp()+interval '90 days');
    insert into public.invitation_publication_entitlements(owner_id,invitation_id,publication_id,source,
      package_id,status,expires_at)
    values ('${owner}','${invitation}','${publication}','payment','basic','active',clock_timestamp()+interval '90 days');
    select public.create_publication_upgrade_payment_order('${publication}','${owner}','premium',${upgradeCode});
  `);
  const upgradeClaim = JSON.parse(upgradeFixture);
  assert.equal(upgradeClaim.created, true);
  const upgradeDetails = sql(`
    select amount || ':' || upgrade_expected_amount || ':' || upgrade_from_plan
    from public.payment_orders where id='${upgradeClaim.order_id}';
  `);
  assert.equal(upgradeDetails, "120000:120000:basic", "upgrade charges the plan-price difference");
  const replay = JSON.parse(sql(`
    set request.jwt.claim.role='service_role';
    select public.create_publication_upgrade_payment_order('${publication}','${owner}','premium',${upgradeCode + 2});
  `));
  assert.equal(replay.order_id, upgradeClaim.order_id);
  assert.equal(replay.created, false);

  const upgradeCancelled = sql(`
    set request.jwt.claim.role='service_role';
    select public.store_prepared_payment_link('${upgradeClaim.order_id}','${owner}',
      'upgrade-link-${upgradeClaim.order_id}','https://pay.payos.vn/${upgradeClaim.order_id}','upgrade-qr',
      (select expires_at from public.payment_orders where id='${upgradeClaim.order_id}'));
    select status from public.cancel_verified_payment_order('${upgradeClaim.order_id}','${owner}',${upgradeCode},
      'upgrade-link-${upgradeClaim.order_id}',120000,'EXPIRED',0,'upgrade-expired-${upgradeClaim.order_id}');
  `);
  assert.equal(upgradeCancelled.split("\n").at(-1), "expired");

  async function payAndPublish(nextSlug, plan, code, sequence) {
    const operationSnapshot = {
      ...snapshot,
      title: `Paid publication ${sequence}`,
      content: { ...snapshot.content, wedding: { couple: {
        bride: { name: `Bride ${sequence}` }, groom: { name: `Groom ${sequence}` },
      } } },
    };
    const publicSnapshot = {
      version: 1,
      title: operationSnapshot.title,
      content: {
        version: 1,
        wedding: { couple: {
          bride: { name: `Bride ${sequence}` }, groom: { name: `Groom ${sequence}` },
        } },
        draft: {},
      },
      theme_configuration: {},
    };
    const opId = sql(`
      set request.jwt.claim.role='service_role';
      do $$
      declare op uuid;
      begin
        op := public.prepare_pending_publication(
          '${invitation}','${owner}','${nextSlug}','${plan}',${quoteJson(operationSnapshot)},'{}','{}',
          (select updated_at from public.invitations where id='${invitation}')
        );
        perform public.create_pending_publication_payment_order(op,'${owner}',${code});
      end $$;
      select id from public.pending_publication_operations where invitation_id='${invitation}' and slug='${nextSlug}';
    `);
    const order = sql(`select id from public.payment_orders where provider_order_code=${code};`);
    const amount = plan === "basic" ? 129000 : plan === "premium" ? 249000 : 349000;
    sql(`
      set request.jwt.claim.role='service_role';
      select public.store_prepared_payment_link('${order}','${owner}','paid-link-${sequence}',
        'https://pay.payos.vn/paid-${sequence}','paid-qr-${sequence}',
        (select expires_at from public.payment_orders where id='${order}'));
      select public.record_verified_payment(${code},'paid-link-${sequence}',${amount},clock_timestamp(),'paid-event-${sequence}');
      select public.fulfill_pending_paid_publication('${opId}','${order}',${quoteJson(publicSnapshot)},array[]::text[]);
      select public.fulfill_pending_paid_publication('${opId}','${order}',${quoteJson(publicSnapshot)},array[]::text[]);
    `);
    return { opId, order, amount, publicSnapshot, slug: nextSlug };
  }

  const firstPublication = await payAndPublish(`paid-${uuid().slice(0, 8)}`, "premium", providerCode + 2, "one");
  const firstPublicationBeforeSecond = JSON.parse(sql(`
    select json_build_object(
      'id',p.id,'invitation_id',p.invitation_id,'owner_id',p.owner_id,'slug',p.slug,
      'snapshot',p.published_snapshot,'payment',o.id,'plan',e.package_id
    )
    from public.invitation_publications p
    join public.payment_orders o on o.publication_id=p.id
    join public.invitation_publication_entitlements e on e.publication_id=p.id and e.source='payment'
    where o.id='${firstPublication.order}';
  `));
  const secondPublication = await payAndPublish(`paid-${uuid().slice(0, 8)}`, "basic", providerCode + 3, "two");
  const publications = JSON.parse(sql(`
    select json_agg(json_build_object(
      'id',p.id,'invitation_id',p.invitation_id,'owner_id',p.owner_id,'slug',p.slug,
      'snapshot',p.published_snapshot,'payment',o.id,'plan',e.package_id
    ) order by p.slug)
    from public.invitation_publications p
    join public.payment_orders o on o.publication_id=p.id
    join public.invitation_publication_entitlements e on e.publication_id=p.id and e.source='payment'
    where p.invitation_id='${invitation}' and not p.legacy
      and o.id in ('${firstPublication.order}','${secondPublication.order}');
  `));
  assert.equal(publications.length, 2);
  assert.notEqual(publications[0].id, publications[1].id);
  assert.notEqual(publications[0].slug, publications[1].slug);
  assert.deepEqual(new Set(publications.map((item) => item.slug)), new Set([firstPublication.slug, secondPublication.slug]));
  assert.deepEqual(new Set(publications.map((item) => item.payment)), new Set([firstPublication.order, secondPublication.order]));
  assert.deepEqual(new Set(publications.map((item) => item.plan)), new Set(["basic", "premium"]));
  for (const publication of publications) {
    assert.equal(publication.invitation_id, invitation);
    assert.equal(publication.owner_id, owner);
  }
  const first = publications.find((item) => item.snapshot.title === "Paid publication one");
  const second = publications.find((item) => item.snapshot.title === "Paid publication two");
  assert.equal(first.snapshot.content.wedding.couple.bride.name, "Bride one");
  assert.equal(first.snapshot.content.wedding.couple.groom.name, "Groom one");
  assert.equal(first.payment, firstPublication.order);
  assert.equal(second.snapshot.content.wedding.couple.bride.name, "Bride two");
  assert.equal(second.snapshot.content.wedding.couple.groom.name, "Groom two");
  assert.equal(second.payment, secondPublication.order);
  assert.deepEqual(first, firstPublicationBeforeSecond);

  const resolvedFirst = JSON.parse(sql(`set role anon; select public.get_published_invitation('${firstPublication.slug}')`));
  const resolvedSecond = JSON.parse(sql(`set role anon; select public.get_published_invitation('${secondPublication.slug}')`));
  assert.equal(resolvedFirst.publication_id, first.id);
  assert.equal(resolvedFirst.snapshot.content.wedding.couple.bride.name, "Bride one");
  assert.equal(resolvedFirst.template_id, "hy-su");
  assert.equal(resolvedFirst.legacy, false);
  assert.equal(resolvedSecond.publication_id, second.id);
  assert.equal(resolvedSecond.snapshot.content.wedding.couple.bride.name, "Bride two");
  assert.equal(resolvedSecond.template_id, "hy-su");
  assert.equal(resolvedSecond.legacy, false);
  for (const resolved of [resolvedFirst, resolvedSecond]) {
    assert.equal("owner_id" in resolved, false);
    assert.equal("payment_order_id" in resolved, false);
    assert.equal("asset_paths" in resolved, false);
  }
});
