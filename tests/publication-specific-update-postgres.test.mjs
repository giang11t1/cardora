import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const databaseUrl = process.env.CARDORA_PUBLICATION_UPDATE_DATABASE_URL
  ?? process.env.CARDORA_PAYMENT_TEST_DATABASE_URL;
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

test("publication updates are isolated, asset-safe, entitlement-bound, and optimistic", async (t) => {
  const workdir = process.env.CARDORA_ASSET_TEST_SUPABASE_WORKDIR;
  if (!databaseUrl || !workdir) return t.skip("Set local DB URL and CARDORA_ASSET_TEST_SUPABASE_WORKDIR for disposable Supabase.");
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(databaseUrl).hostname),
    "publication update integration tests may only use a local disposable database");

  const status = execFileSync("npx", ["--yes", "supabase", "status", "--workdir", workdir, "-o", "env"], { encoding: "utf8" });
  const settings = Object.fromEntries(status.trim().split("\n").map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
  }));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(settings.API_URL).hostname));
  assert.equal(new URL(settings.DB_URL).port, new URL(databaseUrl).port);
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(settings.API_URL, settings.SERVICE_ROLE_KEY, options);
  const client = createClient(settings.API_URL, settings.ANON_KEY, options);
  const email = `publication-update-${uuid()}@example.test`;
  const password = uuid();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  const owner = created.data.user.id;
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
  const invitation = uuid();
  const pubA = uuid();
  const pubB = uuid();
  const assetA = `${owner}/${invitation}/${uuid()}.png`;
  const assetB = `${owner}/${invitation}/${uuid()}.png`;
  const assetReplacement = `${owner}/${invitation}/${uuid()}.png`;
  const slugA = `update-a-${uuid().slice(0, 8)}`;
  const slugB = `update-b-${uuid().slice(0, 8)}`;
  const paymentA = uuid();
  const paymentB = uuid();
  const rsvpId = uuid();
  const guestbookId = uuid();
  const orderCodeA = Math.floor(10000000000000 + Math.random() * 1000000000);
  const orderCodeB = orderCodeA + 1;
  const originalA = {
    version: 1, title: "Publication A",
    content: { version: 1, wedding: { couple: { bride: { name: "A" }, groom: { name: "Groom A" } } } },
    theme_configuration: { storageImage: `storage://${assetA}` },
  };
  const originalB = {
    version: 1, title: "Publication B",
    content: { version: 1, wedding: { couple: { bride: { name: "B" }, groom: { name: "Groom B" } } } },
    theme_configuration: { storageImage: `storage://${assetB}` },
  };
  const storage = client.storage.from("invitation-assets");
  const image = new Blob(["0123456789"], { type: "image/png" });
  t.after(async () => {
    sql(`begin;
      delete from public.payment_orders where invitation_id='${invitation}';
      delete from public.invitation_publication_entitlements where invitation_id='${invitation}';
      delete from public.invitation_publications where invitation_id='${invitation}';
      delete from public.invitations where id='${invitation}';
    commit;`);
    const removed = await admin.storage.from("invitation-assets").remove([assetA, assetB, assetReplacement]);
    assert.ifError(removed.error);
    const deleted = await admin.auth.admin.deleteUser(owner);
    assert.ifError(deleted.error);
  });
  sql(`set request.jwt.claim.role='service_role';
    insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
    values ('${invitation}','${owner}','hy-su','Source draft',
      '{"draft":{"marker":"unchanged"}}'::jsonb,'{"draftTheme":"unchanged"}'::jsonb);`);
  for (const path of [assetA, assetB, assetReplacement]) {
    assert.ifError((await storage.upload(path, image, { contentType: "image/png", upsert: false })).error);
  }
  const setup = `
begin;
set local request.jwt.claim.role = 'service_role';
insert into public.invitation_asset_identities(
  owner_id,invitation_id,asset_key,asset_type,object_name,object_id,status,verified_at,verified_size,verified_sha256
)
select '${owner}','${invitation}','local-image:' || substr(md5(name),1,8) || '-1111-4111-8111-111111111111',
  'image',name,id,'ready',clock_timestamp(),10,repeat('a',64)
from storage.objects where bucket_id='invitation-assets' and name in ('${assetA}','${assetB}','${assetReplacement}');
insert into public.invitation_publications(id,invitation_id,owner_id,slug,bride_name,groom_name,template_id,
  published_snapshot,theme_configuration,asset_paths,status,legacy,published_at,expires_at)
values ('${pubA}','${invitation}','${owner}','${slugA}','A','Groom A','hy-su',
  ${quoteJson(originalA)},${quoteJson(originalA.theme_configuration)},array['${assetA}'],'published',false,
  clock_timestamp()-interval '2 days',clock_timestamp()+interval '60 days'),
  ('${pubB}','${invitation}','${owner}','${slugB}','B','Groom B','hy-su',
  ${quoteJson(originalB)},${quoteJson(originalB.theme_configuration)},array['${assetB}'],'published',false,
  clock_timestamp()-interval '1 day',clock_timestamp()+interval '90 days');
insert into public.invitation_publication_entitlements(publication_id,owner_id,invitation_id,source,package_id,status,expires_at)
values ('${pubA}','${owner}','${invitation}','payment','premium','active',clock_timestamp()+interval '60 days'),
  ('${pubB}','${owner}','${invitation}','payment','basic','active',clock_timestamp()+interval '90 days');
insert into public.payment_orders(id,user_id,invitation_id,publication_id,plan_key,wedding_slug,amount,
  provider_order_code,status,expires_at)
values ('${paymentA}','${owner}','${invitation}','${pubA}','premium','${slugA}',249000,${orderCodeA},
  'cancelled',clock_timestamp()+interval '1 hour'),
  ('${paymentB}','${owner}','${invitation}','${pubB}','basic','${slugB}',129000,${orderCodeB},
  'cancelled',clock_timestamp()+interval '1 hour');
insert into public.invitation_rsvps(id,invitation_id,publication_id,full_name,attending,attendee_count,guest_side,submission_key)
values ('${rsvpId}','${invitation}','${pubA}','RSVP A',true,1,'bride','${uuid()}-${uuid()}');
insert into public.invitation_guestbook_entries(id,publication_id,author_name,message)
values ('${guestbookId}','${pubA}','Guest A','Original message');
commit;
select json_build_object(
  'updated_at',a.updated_at,'published_at',a.published_at,'expires_at',a.expires_at,
  'payments',(select json_agg(json_build_object('id',o.id,'publication_id',o.publication_id,'plan_key',o.plan_key,
    'slug',o.wedding_slug,'amount',o.amount,'status',o.status) order by o.id)
    from public.payment_orders o where o.invitation_id=a.invitation_id),
  'entitlements',(select json_agg(json_build_object('id',e.id,'publication_id',e.publication_id,
    'package_id',e.package_id,'status',e.status,'expires_at',e.expires_at) order by e.publication_id)
    from public.invitation_publication_entitlements e where e.invitation_id=a.invitation_id),
  'rsvp_ids',(select json_agg(r.id order by r.id) from public.invitation_rsvps r where r.invitation_id=a.invitation_id),
  'guestbook_ids',(select json_agg(g.id order by g.id) from public.invitation_guestbook_entries g
    join public.invitation_publications p on p.id=g.publication_id where p.invitation_id=a.invitation_id)
)
from public.invitation_publications a where a.id='${pubA}';
`;
  const initialState = JSON.parse(sql(setup));
  const initialUpdatedAt = initialState.updated_at;

  const updatedSnapshot = {
    ...originalA,
    title: "Publication A updated",
    content: { version: 1, wedding: { couple: { bride: { name: "A updated" }, groom: { name: "Groom A" } } } },
    theme_configuration: { storageImage: `storage://${assetReplacement}` },
  };
  const update = (expected, snapshot, requiredPlan = "basic") => `
set request.jwt.claim.role='service_role';
select public.update_invitation_publication_snapshot(
  '${pubA}','${invitation}','${owner}','${expected}',${quoteJson(snapshot)},'${requiredPlan}'
);`;
  const outcome = JSON.parse(sql(update(initialUpdatedAt, updatedSnapshot, "basic")));
  assert.equal(outcome.publication_id, pubA);
  assert.equal(outcome.invitation_id, invitation);
  assert.equal(outcome.slug, slugA);

  const state = JSON.parse(sql(`
select json_build_object(
  'a',json_build_object('id',a.id,'slug',a.slug,'snapshot',a.published_snapshot,'paths',a.asset_paths,
    'status',a.status,'published_at',a.published_at,'expires_at',a.expires_at,'updated_at',a.updated_at),
  'b',json_build_object('id',b.id,'slug',b.slug,'snapshot',b.published_snapshot,'paths',b.asset_paths,
    'published_at',b.published_at,'expires_at',b.expires_at,'updated_at',b.updated_at),
  'draft',i.content,'theme',i.theme_configuration,
  'payments',(select json_agg(json_build_object('id',o.id,'publication_id',o.publication_id,'plan_key',o.plan_key,
    'slug',o.wedding_slug,'amount',o.amount,'status',o.status) order by o.id)
    from public.payment_orders o where o.invitation_id=i.id),
  'entitlements',(select json_agg(json_build_object('id',e.id,'publication_id',e.publication_id,
    'package_id',e.package_id,'status',e.status,'expires_at',e.expires_at) order by e.publication_id)
    from public.invitation_publication_entitlements e where e.invitation_id=i.id),
  'rsvp_ids',(select json_agg(r.id order by r.id) from public.invitation_rsvps r where r.invitation_id=i.id),
  'guestbook_ids',(select json_agg(g.id order by g.id) from public.invitation_guestbook_entries g
    join public.invitation_publications p on p.id=g.publication_id where p.invitation_id=i.id)
)
from public.invitation_publications a
join public.invitation_publications b on b.invitation_id=a.invitation_id and b.id='${pubB}'
join public.invitations i on i.id=a.invitation_id
where a.id='${pubA}';
`));
  assert.equal(state.a.slug, slugA);
  assert.equal(state.a.snapshot.title, "Publication A updated");
  assert.equal(state.a.snapshot.content.wedding.couple.bride.name, "A updated");
  assert.deepEqual(state.a.paths, [assetReplacement]);
  assert.equal(state.a.published_at, initialState.published_at);
  assert.equal(state.a.expires_at, initialState.expires_at);
  assert.equal(state.a.status, "published");
  assert.equal(state.b.slug, slugB);
  assert.deepEqual(state.b.snapshot, originalB);
  assert.deepEqual(state.b.paths, [assetB]);
  assert.deepEqual(state.draft, { draft: { marker: "unchanged" } });
  assert.deepEqual(state.theme, { draftTheme: "unchanged" });
  assert.deepEqual(state.payments, initialState.payments);
  assert.deepEqual(state.entitlements, initialState.entitlements);
  assert.deepEqual(state.rsvp_ids, initialState.rsvp_ids);
  assert.deepEqual(state.guestbook_ids, initialState.guestbook_ids);

  const unchangedOnFailure = sql(`
select p.published_snapshot::text || '|' || p.asset_paths::text
from public.invitation_publications p where p.id='${pubA}';
`);
  await assert.rejects(asyncSql(update("2000-01-01T00:00:00Z", { ...updatedSnapshot, title: "stale" })));
  await assert.rejects(asyncSql(update(outcome.updated_at, {
    ...updatedSnapshot,
    theme_configuration: { storageImage: `storage://${owner}/${invitation}/${uuid()}.png` },
  })));
  await assert.rejects(asyncSql(update(outcome.updated_at, updatedSnapshot, "luxury")));
  sql(`update public.invitation_publication_entitlements set status='expired'
    where publication_id='${pubA}' and source='payment';`);
  await assert.rejects(asyncSql(update(outcome.updated_at, updatedSnapshot)));
  sql(`update public.invitation_publication_entitlements set status='active'
    where publication_id='${pubA}' and source='payment';`);
assert.equal(sql(`
select p.published_snapshot::text || '|' || p.asset_paths::text
from public.invitation_publications p where p.id='${pubA}';
`), unchangedOnFailure);

  const rollbackSnapshot = { ...updatedSnapshot, title: "Rolled back" };
  const rollback = sql(`
begin;
set local request.jwt.claim.role='service_role';
select public.update_invitation_publication_snapshot(
  '${pubA}','${invitation}','${owner}','${outcome.updated_at}',${quoteJson(rollbackSnapshot)},'basic'
);
rollback;
select published_snapshot->>'title' from public.invitation_publications where id='${pubA}';
`);
  assert.equal(rollback.split("\n").at(-1), "Publication A updated");

  const raceSnapshots = ["Concurrent A", "Concurrent B"].map((title) => ({ ...updatedSnapshot, title }));
  const concurrent = await Promise.allSettled(raceSnapshots.map((snapshot) =>
    asyncSql(update(outcome.updated_at, snapshot))));
  assert.equal(concurrent.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(concurrent.filter((item) => item.status === "rejected").length, 1);
  const finalTitle = sql(`select published_snapshot->>'title' from public.invitation_publications where id='${pubA}';`);
  assert.ok(["Concurrent A", "Concurrent B"].includes(finalTitle));

  const unauthorized = await asyncSql(`
set request.jwt.claim.role='authenticated';
select public.update_invitation_publication_snapshot(
  '${pubA}','${invitation}','${owner}','${outcome.updated_at}',${quoteJson(updatedSnapshot)},'basic'
);`).then(() => null, (error) => error.message);
  assert.match(unauthorized, /trusted server|permission denied/i);
});
