import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { registerAsset } from "./asset-verification-helpers.mjs";

const exec = promisify(execFile);

test("deletion claims serialize with reference creation and preserve claim lifecycle", async (t) => {
  const workdir = process.env.CARDORA_ASSET_TEST_SUPABASE_WORKDIR;
  if (!workdir) return t.skip("Requires disposable local Supabase with all migrations applied.");
  const status = execFileSync("npx", ["--yes", "supabase", "status", "--workdir", workdir, "-o", "env"], { encoding: "utf8" });
  const config = Object.fromEntries(status.trim().split("\n").map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
  }));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.API_URL).hostname));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.DB_URL).hostname));
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(config.API_URL, config.SERVICE_ROLE_KEY, options);
  const client = createClient(config.API_URL, config.ANON_KEY, options);
  const outsider = createClient(config.API_URL, config.ANON_KEY, options);
  const email = `claims-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  const otherCreated = await admin.auth.admin.createUser({ email: `claims-other-${randomUUID()}@example.test`, password, email_confirm: true });
  assert.ifError(otherCreated.error);
  const owner = created.data.user.id;
  const invitation = randomUUID();
  const otherInvitation = randomUUID();
  const paths = new Map();
  const object = async (label, text = label) => {
    const key = randomUUID();
    const path = `${owner}/${invitation}/${key}.png`;
    const blob = new Blob([text], { type: "image/png" });
    paths.set(label, { key, path, text, blob });
    assert.ifError((await client.storage.from("invitation-assets").upload(path, blob, { contentType: blob.type, upsert: false })).error);
    return paths.get(label);
  };
  const sql = (query) => execFileSync("psql", [config.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
  const claim = (path) => admin.rpc("create_invitation_asset_deletion_claim", { p_bucket: "invitation-assets", p_name: path });
  const reserveAndVerify = async (entry, invite = invitation) => {
    assert.ifError((await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invite, p_asset_key: `local-image:${entry.key}`, p_object_name: entry.path,
    })).error);
    assert.equal((await registerAsset(admin, owner, invite, `local-image:${entry.key}`, entry.blob)).status, 200);
  };
  const storage = client.storage.from("invitation-assets");
  try {
    assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
    assert.ifError((await outsider.auth.signInWithPassword({ email: otherCreated.data.user.email, password })).error);
    assert.ifError((await client.from("invitations").insert([
      { id: invitation, owner_id: owner, template_id: "hy-su", title: "Claims", content: {} },
      { id: otherInvitation, owner_id: owner, template_id: "hy-su", title: "Claims other", content: {} },
    ])).error);

    const free = await object("free");
    const rolledBack = sql(`begin; set local role service_role; set local request.jwt.claim.role='service_role';
      select public.create_invitation_asset_deletion_claim('invitation-assets','${free.path}'); rollback`);
    assert.match(rolledBack, /^[0-9a-f-]{36}$/);
    assert.equal(sql(`select count(*) from public.invitation_asset_deletion_claims where object_name='${free.path}'`), "0");
    const [claimed, duplicate] = await Promise.all([claim(free.path), claim(free.path)]);
    assert.ifError(claimed.error);
    assert.ifError(duplicate.error);
    assert.equal(claimed.data, duplicate.data);
    assert.equal((await admin.rpc("get_invitation_asset_deletion_claim", { p_claim: claimed.data })).data[0].state, "claimed");
    assert.ok((await client.rpc("create_invitation_asset_deletion_claim", { p_bucket: "invitation-assets", p_name: free.path })).error);
    assert.ok((await outsider.rpc("create_invitation_asset_deletion_claim", { p_bucket: "invitation-assets", p_name: free.path })).error);
    assert.ok((await storage.update(free.path, new Blob(["replaced"]), { contentType: "image/png" })).error);
    assert.ok((await admin.storage.from("invitation-assets").update(free.path, new Blob(["replaced"]), { contentType: "image/png" })).error);
    assert.ok((await storage.upload(free.path, free.blob, { contentType: free.blob.type, upsert: true })).error);
    const started = await admin.rpc("begin_invitation_asset_deletion", { p_claim: claimed.data });
    assert.ifError(started.error);
    assert.equal(started.data[0].object_id !== null, true);
    assert.ifError((await admin.rpc("record_invitation_asset_deletion_outcome", {
      p_claim: claimed.data, p_outcome: "failed", p_detail: "test retry",
    })).error);
    assert.ifError((await admin.rpc("begin_invitation_asset_deletion", { p_claim: claimed.data })).error);
    assert.ok((await admin.rpc("record_invitation_asset_deletion_outcome", {
      p_claim: randomUUID(), p_outcome: "failed",
    })).error);
    assert.ok((await admin.rpc("record_invitation_asset_deletion_outcome", {
      p_claim: claimed.data, p_outcome: "deleted",
    })).error, "a claim cannot be finalized deleted while the object still exists");

    const draft = await object("draft");
    await client.from("invitations").update({ content: { cover: `storage://${draft.path}` } }).eq("id", invitation);
    assert.ok((await claim(draft.path)).error);

    const pending = await object("pending", "pending");
    await reserveAndVerify(pending);
    const current = await admin.from("invitations").select("updated_at").eq("id", invitation).single();
    assert.ifError(current.error);
    const operation = await admin.rpc("prepare_pending_publication", {
      p_invitation_id: invitation, p_owner_id: owner, p_slug: `claim-pending-${randomUUID()}`,
      p_plan_key: "basic", p_content_snapshot: { content: { cover: `local-image:${pending.key}` } },
      p_theme_snapshot: {}, p_asset_map: { [`local-image:${pending.key}`]: pending.path },
      p_expected_updated_at: current.data.updated_at,
    });
    assert.ifError(operation.error);
    assert.ok((await claim(pending.path)).error);

    const published = await object("published");
    const publication = await admin.from("invitation_publications").insert({
      invitation_id: invitation, owner_id: owner, slug: `claim-pub-${randomUUID()}`,
      template_id: "hy-su", published_snapshot: { content: {} }, theme_configuration: {},
      asset_paths: [published.path], status: "published", published_at: new Date().toISOString(),
    });
    assert.ifError(publication.error);
    assert.ok((await claim(published.path)).error);

    const legacy = await object("legacy");
    assert.ifError((await admin.from("invitation_published_assets").insert({
      owner_id: owner, invitation_id: invitation, object_name: legacy.path,
    })).error);
    assert.ok((await claim(legacy.path)).error);

    const reservation = await object("reserved");
    assert.ifError((await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invitation, p_asset_key: `local-image:${reservation.key}`, p_object_name: reservation.path,
    })).error);
    assert.ok((await claim(reservation.path)).error);

    const unresolved = await object("unverified");
    assert.ifError((await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invitation, p_asset_key: `local-image:${unresolved.key}`, p_object_name: unresolved.path,
    })).error);
    assert.ok((await claim(unresolved.path)).error);

    const unresolvedLocal = await object("unresolved-local");
    const unresolvedSave = await client.from("invitations").update({
      content: { cover: `local-image:${unresolvedLocal.key}` },
    }).eq("id", invitation);
    assert.ifError(unresolvedSave.error);
    assert.ok((await claim(unresolvedLocal.path)).error);

    const payment = await object("payment");
    const prepId = randomUUID();
    sql(`insert into public.payment_preparations(id,user_id,invitation_id,plan_key,wedding_slug,content_snapshot,asset_map,status,expires_at)
      values ('${prepId}','${owner}','${otherInvitation}','basic','claim-pay-${prepId}','{}'::jsonb,
        '{"cover":"${payment.path}"}'::jsonb,'active',now()+interval '1 hour')`);
    assert.ok((await claim(payment.path)).error);

    const claimedReference = await object("claimed-reference");
    const priorClaim = await claim(claimedReference.path);
    assert.ifError(priorClaim.error);
    const draftUpdate = await client.from("invitations").update({ content: { cover: `storage://${claimedReference.path}` } }).eq("id", invitation);
    assert.ok(draftUpdate.error);
    const reserveAfter = await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invitation, p_asset_key: `local-image:${claimedReference.key}`, p_object_name: claimedReference.path,
    });
    assert.ok(reserveAfter.error);
    const lateOperation = await admin.rpc("prepare_pending_publication", {
      p_invitation_id: invitation, p_owner_id: owner, p_slug: `claim-op-${randomUUID()}`,
      p_plan_key: "basic", p_content_snapshot: { content: { cover: `local-image:${claimedReference.key}` } },
      p_theme_snapshot: {}, p_asset_map: { [`local-image:${claimedReference.key}`]: claimedReference.path },
      p_expected_updated_at: (await admin.from("invitations").select("updated_at").eq("id", invitation).single()).data.updated_at,
    });
    assert.ok(lateOperation.error);
    assert.ok((await admin.rpc("complete_asset_verification", {
      p_owner: owner, p_invitation: invitation, p_key: `local-image:${claimedReference.key}`,
      p_object: randomUUID(), p_size: claimedReference.blob.size, p_sha256: "0".repeat(64),
    })).error);
    const publishAfter = await admin.from("invitation_publications").insert({
      invitation_id: invitation, owner_id: owner, slug: `claim-late-${randomUUID()}`,
      template_id: "hy-su", published_snapshot: { content: {} }, theme_configuration: {},
      asset_paths: [claimedReference.path], status: "published", published_at: new Date().toISOString(),
    });
    assert.ok(publishAfter.error);

    const race = await object("race");
    const pgArgs = [config.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c"];
    const draftWriter = exec("psql", [...pgArgs, `begin;
      update public.invitations set content='{"race":"storage://${race.path}"}'::jsonb where id='${otherInvitation}';
      select pg_sleep(0.35); commit`]);
    await new Promise((resolve) => setTimeout(resolve, 40));
    const raceClaim = claim(race.path).then(({ data, error }) => { if (error) throw error; return data; });
    const [writerResult, claimResult] = await Promise.allSettled([draftWriter, raceClaim]);
    assert.equal([writerResult, claimResult].filter((result) => result.status === "fulfilled").length, 1);
    const raceClaimed = sql(`select exists(select 1 from public.invitation_asset_deletion_claims where object_name='${race.path}')`);
    const raceReferenced = sql(`select exists(select 1 from public.invitation_draft_assets where object_name='${race.path}')`);
    assert.notEqual(raceClaimed, raceReferenced);
  } finally {
    await admin.auth.admin.deleteUser(owner);
    await admin.auth.admin.deleteUser(otherCreated.data.user.id);
  }
});
