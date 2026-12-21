import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { registerAsset } from "./asset-verification-helpers.mjs";
import { registerVerifiedAsset } from "../src/lib/trusted-asset-registration.ts";

test("legacy draft references backfill from persisted pending mappings without guessing", async (t) => {
  const workdir = process.env.CARDORA_ASSET_BACKFILL_TEST_WORKDIR;
  if (!workdir) return t.skip("Requires a disposable local stack reset through migration 20261219160000.");
  const status = execFileSync("npx", ["--yes", "supabase", "status", "--workdir", workdir, "-o", "env"], { encoding: "utf8" });
  const config = Object.fromEntries(status.trim().split("\n").map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
  }));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.API_URL).hostname));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.DB_URL).hostname));
  const sql = (query) => execFileSync("psql", [config.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
  assert.equal(sql("select to_regclass('public.invitation_draft_assets') is null"), "t");
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(config.API_URL, config.SERVICE_ROLE_KEY, options);
  const client = createClient(config.API_URL, config.ANON_KEY, options);
  const email = `backfill-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  const owner = created.data.user.id;
  const invitation = randomUUID();
  const image = `local-image:${randomUUID()}`;
  const music = `local:${randomUUID()}`;
  const unresolved = `local-image:${randomUUID()}`;
  const path = (id, ext) => `${owner}/${invitation}/${id}.${ext}`;
  const imagePath = path(image.split(":")[1], "png");
  const musicPath = path(randomUUID(), "mp3");
  const explicitPath = path(randomUUID(), "png");
  const missingPath = path(randomUUID(), "png");
  const invalidPath = `${randomUUID()}/${invitation}/${randomUUID()}.png`;
  const content = { image, music, unresolved, explicit: `storage://${explicitPath}`, missing: `storage://${missingPath}`, invalid: `storage://${invalidPath}` };
  try {
    assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
    const bucket = client.storage.from("invitation-assets");
    for (const [object, type] of [[imagePath, "image/png"], [musicPath, "audio/mpeg"], [explicitPath, "image/png"]]) {
      assert.ifError((await bucket.upload(object, new Blob(["legacy"], { type }), { contentType: type })).error);
    }
    assert.ifError((await client.from("invitations").insert({
      id: invitation, owner_id: owner, template_id: "hy-su", title: "Legacy", content,
    })).error);
    const operation = randomUUID();
    const snapshot = JSON.stringify({ content: { image, music } }).replaceAll("'", "''");
    const map = JSON.stringify({ [image]: imagePath, [music]: musicPath }).replaceAll("'", "''");
    sql(`insert into public.pending_publication_operations(id, invitation_id, owner_id, slug, plan_key, content_snapshot, theme_snapshot, asset_map)
      values ('${operation}', '${invitation}', '${owner}', 'legacy-${operation}', 'basic', '${snapshot}'::jsonb, '{}'::jsonb, '${map}'::jsonb)`);
    for (const file of ["20261219170000_draft_asset_references.sql", "20261219180000_durable_asset_identity_mapping.sql"]) {
      execFileSync("psql", [config.DB_URL, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", `supabase/migrations/${file}`], { encoding: "utf8" });
    }
    assert.equal(sql(`select count(*) from public.invitation_asset_identities where invitation_id='${invitation}' and status='ready'`), "2");
    for (const [key, object] of [[image, imagePath], [music, musicPath], [`storage://${explicitPath}`, explicitPath]]) {
      assert.equal(sql(`select object_name from public.invitation_draft_assets where invitation_id='${invitation}' and asset_key='${key}'`), object);
    }
    for (const key of [unresolved, `storage://${missingPath}`, `storage://${invalidPath}`]) {
      assert.equal(sql(`select object_name is null from public.invitation_draft_assets where invitation_id='${invitation}' and asset_key='${key}'`), "t");
    }
    assert.deepEqual((await client.from("invitations").select("content").eq("id", invitation).single()).data.content, content);
    execFileSync("psql", [config.DB_URL, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", "supabase/migrations/20261219190000_trusted_asset_registration.sql"], { encoding: "utf8" });
    assert.equal(sql(`select count(*) from public.invitation_asset_identities where invitation_id='${invitation}' and verified_at is null`), "2");
    assert.equal(sql(`select count(*) from public.invitation_draft_assets where invitation_id='${invitation}' and asset_key in ('${image}','${music}') and object_name is null`), "2");
    assert.equal((await admin.rpc("pending_publication_assets_ready", { p_operation: operation, p_owner: owner })).data, false);
    assert.equal((await registerAsset(admin, owner, invitation, image, new Blob(["legacy"]))).status, 200);
    assert.equal((await registerVerifiedAsset(admin, owner, { invitationId: invitation, assetKey: music })).status, 200);
    assert.equal((await admin.rpc("pending_publication_assets_ready", { p_operation: operation, p_owner: owner })).data, true);
    assert.ok((await admin.storage.from("invitation-assets").remove([musicPath])).error);
  } finally {
    sql(`delete from public.pending_publication_assets where operation_id in (select id from public.pending_publication_operations where invitation_id='${invitation}');
      delete from public.pending_publication_operations where invitation_id='${invitation}';
      delete from public.invitation_asset_identities where invitation_id='${invitation}';
      delete from public.invitations where id='${invitation}'`);
    assert.ifError((await admin.storage.from("invitation-assets").remove([imagePath, musicPath, explicitPath])).error);
    assert.ifError((await admin.auth.admin.deleteUser(owner)).error);
  }
});
