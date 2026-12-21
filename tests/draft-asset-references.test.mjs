import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { registerAsset } from "./asset-verification-helpers.mjs";

test("draft saves synchronize asset references with revision checks", async (t) => {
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
  const email = `draft-${randomUUID()}@example.test`;
  const password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(user.error);
  const owner = user.data.user.id;
  const id = randomUUID();
  const images = [randomUUID(), randomUUID()];
  const keys = images.map((value) => `local-image:${value}`);
  const paths = images.map((value) => `${owner}/${id}/${value}.png`);
  const sql = (query) => execFileSync("psql", [settings.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
  try {
    assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
    const bucket = client.storage.from("invitation-assets");
    for (const [index, path] of paths.entries()) {
      assert.ifError((await bucket.upload(path, new Blob([`image-${index}`], { type: "image/png" }), { contentType: "image/png" })).error);
    }
    let result = await client.from("invitations").insert({
      id, owner_id: owner, template_id: "hy-su", title: "Test", content: { cover: keys[0] },
    }).select("draft_revision").single();
    assert.ifError(result.error);
    const revision = result.data.draft_revision;
    for (const [index, path] of paths.entries()) {
      assert.ifError((await client.rpc("reserve_invitation_asset_upload", {
        p_invitation_id: id, p_asset_key: keys[index], p_object_name: path,
      })).error);
      assert.equal((await registerAsset(admin, owner, id, keys[index], new Blob([`image-${index}`], { type: "image/png" }))).status, 200);
    }
    assert.equal(sql(`select object_name from public.invitation_draft_assets where invitation_id='${id}'`), paths[0]);
    result = await client.from("invitations").update({ content: { gallery: [keys[1]] } })
      .eq("id", id).eq("draft_revision", revision).select("draft_revision").single();
    assert.ifError(result.error);
    assert.equal(sql(`select object_name from public.invitation_draft_assets where invitation_id='${id}'`), paths[1]);
    const stale = await client.from("invitations").update({ content: { cover: keys[0] } })
      .eq("id", id).eq("draft_revision", revision).select("id");
    assert.ifError(stale.error);
    assert.deepEqual(stale.data, []);
    const invalid = await client.from("invitations").update({ content: { cover: `storage://${randomUUID()}/${id}/${images[0]}.png` } }).eq("id", id);
    assert.ok(invalid.error);
    assert.equal(sql(`select object_name from public.invitation_draft_assets where invitation_id='${id}'`), paths[1]);
    assert.ok((await admin.storage.from("invitation-assets").remove([paths[1]])).error);
    const currentRevision = result.data.draft_revision;
    const concurrent = await Promise.all([
      client.from("invitations").update({ content: { cover: keys[0] } }).eq("id", id)
        .eq("draft_revision", currentRevision).select("id"),
      client.from("invitations").update({ content: { cover: keys[1] } }).eq("id", id)
        .eq("draft_revision", currentRevision).select("id"),
    ]);
    assert.ok(concurrent.every((entry) => !entry.error));
    assert.equal(concurrent.reduce((sum, entry) => sum + entry.data.length, 0), 1);
    const saved = await client.from("invitations").select("content").eq("id", id).single();
    assert.ifError(saved.error);
    assert.equal(sql(`select asset_key from public.invitation_draft_assets where invitation_id='${id}'`), saved.data.content.cover);
    result = await client.from("invitations").update({ content: {} }).eq("id", id).select("id").single();
    assert.ifError(result.error);
    assert.equal(sql(`select count(*) from public.invitation_draft_assets where invitation_id='${id}'`), "0");
  } finally {
    sql(`delete from public.invitation_asset_identities where invitation_id='${id}'; delete from public.invitations where id='${id}'`);
    assert.ifError((await admin.storage.from("invitation-assets").remove(paths)).error);
    assert.ifError((await admin.auth.admin.deleteUser(owner)).error);
  }
});
