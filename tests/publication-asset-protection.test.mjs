import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { registerAsset } from "./asset-verification-helpers.mjs";

test("pending asset validation and client immutability use real local Storage", async (t) => {
  const workdir = process.env.CARDORA_ASSET_TEST_SUPABASE_WORKDIR;
  if (!workdir) return t.skip("Set CARDORA_ASSET_TEST_SUPABASE_WORKDIR to the disposable local Supabase workdir.");
  const status = execFileSync("npx", ["--yes", "supabase", "status", "--workdir", workdir, "-o", "env"], { encoding: "utf8" });
  const settings = Object.fromEntries(status.trim().split("\n").map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
  }));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(settings.API_URL).hostname));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(settings.DB_URL).hostname));
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(settings.API_URL, settings.SERVICE_ROLE_KEY, options);
  const client = createClient(settings.API_URL, settings.ANON_KEY, options);
  const email = `asset-${randomUUID()}@example.test`;
  const password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(user.error);
  const owner = user.data.user.id;
  const invitation = randomUUID();
  const imageA = randomUUID();
  const imageB = randomUUID();
  const keyA = `local-image:${imageA}`;
  const keyB = `local-image:${imageB}`;
  const pathA = `${owner}/${invitation}/${imageA}.png`;
  const pathB = `${owner}/${invitation}/${imageB}.png`;
  const sql = (query) => execFileSync("psql", [settings.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
  const rpc = (slug, key, path, revision) => admin.rpc("prepare_pending_publication", {
    p_invitation_id: invitation, p_owner_id: owner, p_slug: slug, p_plan_key: "basic",
    p_content_snapshot: { content: { image: key } }, p_theme_snapshot: {}, p_asset_map: { [key]: path },
    p_expected_updated_at: revision,
  });
  try {
    assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
    sql(`insert into public.invitations(id,owner_id,template_id,title,content)
      values ('${invitation}','${owner}','hy-su','Asset test','{"image":"${keyA}"}')`);
    const bucket = client.storage.from("invitation-assets");
    const original = new Blob(["first-image-bytes"], { type: "image/png" });
    assert.ifError((await bucket.upload(pathA, original, { contentType: "image/png", upsert: false })).error);
    let revision = sql(`select updated_at from public.invitations where id='${invitation}'`);
    const unverified = await rpc("asset-test-unverified", keyA, pathA, revision);
    assert.ok(unverified.error, "unverified assets cannot be reserved for publication");
    assert.ifError((await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invitation, p_asset_key: keyA, p_object_name: pathA,
    })).error);
    assert.equal((await registerAsset(admin, owner, invitation, keyA, original)).status, 200);
    const first = await rpc("asset-test-first", keyA, pathA, revision);
    assert.ifError(first.error);
    assert.equal((await admin.rpc("pending_publication_assets_ready", { p_operation: first.data, p_owner: owner })).data, true);
    assert.ifError((await bucket.upload(pathB, new Blob(["second-image-bytes"], { type: "image/png" }), { contentType: "image/png", upsert: false })).error);
    assert.ifError((await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invitation, p_asset_key: keyB, p_object_name: pathB,
    })).error);
    assert.equal((await registerAsset(admin, owner, invitation, keyB, new Blob(["second-image-bytes"], { type: "image/png" }))).status, 200);
    sql(`update public.invitations set title='Changed draft',content='{"image":"${keyB}"}' where id='${invitation}'`);
    revision = sql(`select updated_at from public.invitations where id='${invitation}'`);
    const second = await rpc("asset-test-second", keyB, pathB, revision);
    assert.ifError(second.error);
    const explicit = await admin.rpc("prepare_pending_publication", {
      p_invitation_id: invitation, p_owner_id: owner, p_slug: "asset-test-explicit", p_plan_key: "basic",
      p_content_snapshot: { content: { image: `storage://${pathA}` } }, p_theme_snapshot: {}, p_asset_map: {},
      p_expected_updated_at: revision,
    });
    assert.ifError(explicit.error);
    assert.equal((await admin.rpc("pending_publication_assets_ready", { p_operation: explicit.data, p_owner: owner })).data, false);
    const invalid = await rpc("asset-test-invalid", keyA, `${randomUUID()}/${invitation}/${imageA}.png`, revision);
    assert.ok(invalid.error, "foreign owner asset rejected");
    const missing = await rpc("asset-test-missing", keyA, `${owner}/${invitation}/${randomUUID()}.png`, revision);
    assert.ok(missing.error, "missing object rejected");
    const update = await bucket.update(pathA, new Blob(["replacement"], { type: "image/png" }), { contentType: "image/png" });
    assert.ok(update.error, "client overwrite rejected");
    await bucket.remove([pathA]);
    const adminBucket = admin.storage.from("invitation-assets");
    const privilegedUpdate = await adminBucket.update(pathA, new Blob(["replacement"], { type: "image/png" }), { contentType: "image/png" });
    assert.ok(privilegedUpdate.error, "privileged overwrite of referenced object rejected");
    const privilegedRemove = await adminBucket.remove([pathA]);
    assert.ok(privilegedRemove.error, "privileged deletion of referenced object rejected");
    const downloaded = await bucket.download(pathA);
    assert.ifError(downloaded.error);
    assert.equal(await downloaded.data.text(), "first-image-bytes");
    assert.equal(sql(`select count(*) from public.pending_publication_assets where
      (operation_id='${first.data}' and object_name='${pathA}') or (operation_id='${second.data}' and object_name='${pathB}')`), "2");
    const ready = await admin.rpc("pending_publication_assets_ready", { p_operation: first.data, p_owner: owner });
    assert.ifError(ready.error);
    assert.equal(ready.data, true);
    const denied = await client.rpc("pending_publication_assets_ready", { p_operation: first.data, p_owner: owner });
    assert.ok(denied.error);
    assert.ifError((await admin.rpc("release_pending_publication", {
      p_operation_id: first.data, p_owner_id: owner, p_expired_only: false,
    })).error);
    assert.equal((await admin.rpc("pending_publication_assets_ready", { p_operation: first.data, p_owner: owner })).data, false);
    assert.ok((await adminBucket.remove([pathA])).error, "registered identity retains upload protection");
    assert.equal((await admin.rpc("pending_publication_assets_ready", { p_operation: second.data, p_owner: owner })).data, true);
  } finally {
    sql(`delete from public.pending_publication_assets where operation_id in
      (select id from public.pending_publication_operations where invitation_id='${invitation}');
      delete from public.pending_publication_operations where invitation_id='${invitation}';
      delete from public.invitation_asset_identities where invitation_id='${invitation}';
      delete from public.invitations where id='${invitation}'`);
    const removed = await admin.storage.from("invitation-assets").remove([pathA, pathB]);
    assert.ifError(removed.error);
    const deleted = await admin.auth.admin.deleteUser(owner);
    assert.ifError(deleted.error);
  }
});
