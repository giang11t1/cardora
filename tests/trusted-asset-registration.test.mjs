import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";
import { registerVerifiedAsset } from "../src/lib/trusted-asset-registration.ts";
import { z } from "zod";

test("trusted registration endpoint verifies real Storage and rejects RPC bypasses", async (t) => {
  const workdir = process.env.CARDORA_ASSET_TEST_SUPABASE_WORKDIR;
  if (!workdir) return t.skip("A disposable local Supabase workdir is required.");
  const status = execFileSync("npx", ["--yes", "supabase", "status", "--workdir", workdir, "-o", "env"], { encoding: "utf8" });
  const config = Object.fromEntries(status.trim().split("\n").map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
  }));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.API_URL).hostname));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.DB_URL).hostname));
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(config.API_URL, config.SERVICE_ROLE_KEY, opts);
  const client = createClient(config.API_URL, config.ANON_KEY, opts);
  const anonymous = createClient(config.API_URL, config.ANON_KEY, opts);
  const email = `trusted-${randomUUID()}@example.test`;
  const password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(user.error);
  const otherEmail = `other-${randomUUID()}@example.test`;
  const other = await admin.auth.admin.createUser({ email: otherEmail, password, email_confirm: true });
  assert.ifError(other.error);
  const outsider = createClient(config.API_URL, config.ANON_KEY, opts);
  assert.ifError((await outsider.auth.signInWithPassword({ email: otherEmail, password })).error);
  const owner = user.data.user.id;
  const invitation = randomUUID();
  const image = `local-image:${randomUUID()}`;
  const music = `local:${randomUUID()}`;
  const ghost = `local-image:${randomUUID()}`;
  const foreign = `local-image:${randomUUID()}`;
  const path = (key, ext) => `${owner}/${invitation}/${key.split(":")[1]}.${ext}`;
  const imagePath = path(image, "png");
  const musicPath = path(music, "mp3");
  const ghostPath = path(ghost, "png");
  const foreignPath = path(foreign, "png");
  const sql = (query) => execFileSync("psql", [config.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
  let session = client;
  const code = ts.transpileModule(readFileSync("src/app/api/invitations/[invitationId]/assets/verify/route.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const route = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { Response, URL, TextDecoder })(name => {
    if (name === "zod") return { z };
    if (name === "@/lib/supabase/server") return { serverSupabase: async () => session };
    if (name === "@/lib/supabase/admin") return { adminSupabase: () => admin };
    if (name === "@/lib/trusted-asset-registration") return { registerVerifiedAsset };
    if (name === "@/lib/partner-invitation-access") return { canAccessInvitation: async (id, userId) =>
      !!(await session.from("invitations").select("id").eq("id", id).eq("owner_id", userId).maybeSingle()).data };
    throw new Error(name);
  }, route, route.exports);
  const origin = "http://localhost:3000";
  const reserve = (key, object) => client.rpc("reserve_invitation_asset_upload", {
    p_invitation_id: invitation, p_asset_key: key, p_object_name: object,
  });
  const request = (key, value, overrides = {}) => route.exports.POST(
    new Request(`${origin}/api/invitations/${invitation}/assets/verify`, {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ assetKey: key, size: Buffer.byteLength(value), sha256: createHash("sha256").update(value).digest("hex"), ...overrides }),
    }), { params: Promise.resolve({ invitationId: invitation }) },
  );
  try {
    assert.ifError((await client.from("invitations").insert({
      id: invitation, owner_id: owner, template_id: "hy-su", title: "Test", content: { image, music },
    })).error);
    for (const [key, object] of [[image, imagePath], [music, musicPath], [ghost, ghostPath], [foreign, foreignPath]]) {
      assert.ifError((await reserve(key, object)).error);
    }
    const args = { p_invitation_id: invitation, p_asset_key: image, p_object_name: imagePath };
    assert.ok((await client.rpc("register_invitation_asset_identity", args)).error);
    assert.ok((await anonymous.rpc("register_invitation_asset_identity", args)).error);
    assert.ok((await client.rpc("complete_asset_verification", {
      p_owner: owner, p_invitation: invitation, p_key: image, p_object: randomUUID(), p_size: 5, p_sha256: "0".repeat(64),
    })).error);
    session = anonymous;
    assert.equal((await request(image, "image")).status, 401);
    session = outsider;
    assert.equal((await request(image, "image")).status, 403);
    session = client;
    assert.equal((await request(image, "image")).status, 409);
    const bucket = client.storage.from("invitation-assets");
    assert.ifError((await bucket.upload(imagePath, new Blob(["image"], { type: "image/png" }), { contentType: "image/png" })).error);
    assert.ifError((await bucket.upload(musicPath, new Blob(["audio"], { type: "audio/mpeg" }), { contentType: "audio/mpeg" })).error);
    assert.ok((await admin.storage.from("invitation-assets").update(imagePath, new Blob(["other"], { type: "image/png" }), { contentType: "image/png" })).error);
    assert.equal((await request(image, "image", { size: 9 })).status, 409);
    assert.equal((await request(image, "image", { sha256: "0".repeat(64) })).status, 409);
    const fetchOriginal = globalThis.fetch;
    globalThis.fetch = (url, options) => typeof url === "string" && url.includes("/storage/v1/object/sign/") && url.includes("?token=")
      ? Promise.resolve(new Response("im", { status: 200 })) : fetchOriginal(url, options);
    try { assert.equal((await request(image, "image")).status, 409); }
    finally { globalThis.fetch = fetchOriginal; }
    assert.equal(sql(`select verified_at is null from public.invitation_asset_identities where asset_key='${image}'`), "t");
    let replacementRejected = false;
    globalThis.fetch = async (url, options) => {
      if (typeof url === "string" && url.includes("/storage/v1/object/sign/") && url.includes("?token=")) {
        replacementRejected = !!(await admin.storage.from("invitation-assets").update(imagePath, new Blob(["other"], { type: "image/png" }), { contentType: "image/png" })).error;
      }
      return fetchOriginal(url, options);
    };
    try { assert.equal((await request(image, "image")).status, 200); }
    finally { globalThis.fetch = fetchOriginal; }
    assert.equal(replacementRejected, true);
    const responses = await Promise.all([request(music, "audio"), request(music, "audio")]);
    assert.deepEqual(responses.map((response) => response.status), [200, 200]);
    assert.equal((await request(image, "image")).status, 200);
    assert.equal((await request(music, "audio")).status, 200);
    assert.equal(sql(`select count(*) from public.invitation_draft_assets where invitation_id='${invitation}' and object_name is not null`), "2");
    sql(`insert into storage.objects(id,bucket_id,name,owner_id,metadata) values
      ('${randomUUID()}','invitation-assets','${ghostPath}','${owner}','{"size":5}'::jsonb)`);
    assert.notEqual((await request(ghost, "ghost")).status, 200, "metadata without physical bytes cannot verify");
    assert.equal(sql(`select verified_at is null from public.invitation_asset_identities where asset_key='${ghost}'`), "t");
    sql(`insert into storage.objects(id,bucket_id,name,owner_id,metadata) values
      ('${randomUUID()}','invitation-assets','${foreignPath}','${other.data.user.id}','{"size":5}'::jsonb)`);
    assert.equal((await request(foreign, "image")).status, 409);
    assert.equal((await request(`local:${randomUUID()}`, "audio")).status, 409);
  } finally {
    sql(`delete from public.invitation_asset_identities where invitation_id='${invitation}';
      delete from public.invitations where id='${invitation}';
      set storage.allow_delete_query = 'true';
      delete from storage.objects where name in ('${ghostPath}','${foreignPath}') and bucket_id='invitation-assets'`);
    assert.ifError((await admin.storage.from("invitation-assets").remove([imagePath, musicPath])).error);
    assert.ifError((await admin.auth.admin.deleteUser(owner)).error);
    assert.ifError((await admin.auth.admin.deleteUser(other.data.user.id)).error);
  }
});
