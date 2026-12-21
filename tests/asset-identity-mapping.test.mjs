import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { uploadInvitationImage } from "../src/lib/image-storage-upload.ts";
import { uploadInvitationMusic } from "../src/lib/music-storage-upload.ts";
import { installAssetVerificationFetch, registerAsset } from "./asset-verification-helpers.mjs";

test("registered image and music identities resolve current draft references", async (t) => {
  const workdir = process.env.CARDORA_ASSET_TEST_SUPABASE_WORKDIR;
  if (!workdir) return t.skip("A disposable local Supabase workdir is required.");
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
  const email = `identity-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  const owner = created.data.user.id;
  const invitation = randomUUID();
  const image = `local-image:${randomUUID()}`;
  const music = `local:${randomUUID()}`;
  const signedImage = `local-image:${randomUUID()}`;
  const earlyMusic = `local:${randomUUID()}`;
  const retryImage = `local-image:${randomUUID()}`;
  const failedMusic = `local:${randomUUID()}`;
  const imgPath = `${owner}/${invitation}/${image.split(":")[1]}.png`;
  const audioPath = `${owner}/${invitation}/${music.split(":")[1]}.mp3`;
  const signedPath = `${owner}/${invitation}/${signedImage.split(":")[1]}.png`;
  const earlyMusicPath = `${owner}/${invitation}/${earlyMusic.split(":")[1]}.mp3`;
  const retryPath = `${owner}/${invitation}/${retryImage.split(":")[1]}.png`;
  const failedMusicPath = `${owner}/${invitation}/${failedMusic.split(":")[1]}.mp3`;
  const sql = (query) => execFileSync("psql", [config.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
  const register = (key, value) => registerAsset(admin, owner, invitation, key, new Blob([value]));
  const restoreFetch = installAssetVerificationFetch(admin, owner);
  try {
    assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
    assert.ifError((await client.from("invitations").insert({
      id: invitation, owner_id: owner, template_id: "hy-su", title: "Test", content: { image, music },
    })).error);
    assert.notEqual((await register(music, "audio")).status, 200, "missing upload cannot register");
    const bucket = client.storage.from("invitation-assets");
    const reserve = (key, path) => client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invitation, p_asset_key: key, p_object_name: path,
    });
    assert.ifError((await reserve(image, imgPath)).error);
    assert.ifError((await reserve(music, audioPath)).error);
    assert.equal(await uploadInvitationImage(client, owner, invitation, image, new Blob(["image"], { type: "image/png" })), imgPath);
    assert.ifError((await bucket.upload(audioPath, new Blob(["audio"], { type: "audio/mpeg" }), { contentType: "audio/mpeg" })).error);
    assert.ok((await admin.storage.from("invitation-assets").remove([audioPath])).error, "reservation protects an unregistered upload");
    assert.equal(sql(`select count(*) from public.invitation_draft_assets where invitation_id='${invitation}' and object_name is not null`), "1");
    assert.equal((await register(image, "image")).status, 200);
    assert.equal(await uploadInvitationMusic(client, owner, invitation, music, new Blob(["audio"], { type: "audio/mpeg" })), audioPath);
    assert.equal((await register(music, "audio")).status, 200);
    assert.equal(sql(`select count(*) from public.invitation_asset_identities where invitation_id='${invitation}'`), "2");
    assert.equal(sql(`select count(*) from public.invitation_draft_assets where invitation_id='${invitation}' and object_name is not null`), "2");
    assert.notEqual((await register(music, "image")).status, 200);
    assert.ok((await admin.storage.from("invitation-assets").remove([audioPath])).error);
    assert.ifError((await client.from("invitations").update({ content: {} }).eq("id", invitation)).error);
    assert.equal((await register(music, "audio")).status, 200);
    assert.equal(sql(`select count(*) from public.invitation_draft_assets where invitation_id='${invitation}'`), "0");
    assert.ifError((await client.from("invitations").update({ content: { music } }).eq("id", invitation)).error);
    assert.equal(sql(`select object_name from public.invitation_draft_assets where invitation_id='${invitation}'`), audioPath);
    assert.ifError((await reserve(signedImage, signedPath)).error);
    const signed = await bucket.createSignedUploadUrl(signedPath, { upsert: false });
    assert.ifError(signed.error);
    assert.ifError((await bucket.uploadToSignedUrl(signedPath, signed.data.token, new Blob(["signed"], { type: "image/png" }), { contentType: "image/png" })).error);
    assert.equal((await register(signedImage, "signed")).status, 200);
    assert.ifError((await reserve(earlyMusic, earlyMusicPath)).error);
    assert.equal(await uploadInvitationMusic(client, owner, invitation, earlyMusic, new Blob(["early"], { type: "audio/mpeg" })), earlyMusicPath);
    assert.equal(await uploadInvitationMusic(client, owner, invitation, earlyMusic, new Blob(["early"], { type: "audio/mpeg" })), earlyMusicPath);
    await assert.rejects(uploadInvitationMusic(client, owner, invitation, earlyMusic, new Blob(["different"], { type: "audio/mpeg" })), /không khớp/);
    assert.ifError((await client.from("invitations").update({ content: { signedImage, earlyMusic } }).eq("id", invitation)).error);
    assert.equal(sql(`select count(*) from public.invitation_draft_assets where invitation_id='${invitation}' and object_name is not null`), "2");
    const verificationFetch = globalThis.fetch;
    globalThis.fetch = (url, opts) => typeof url === "string" && url.startsWith("/api/invitations/")
      ? Promise.resolve(new Response(null, { status: 503 })) : verificationFetch(url, opts);
    await assert.rejects(uploadInvitationImage(client, owner, invitation, retryImage, new Blob(["retry"], { type: "image/png" })), /Không bảo vệ/);
    globalThis.fetch = verificationFetch;
    assert.ok((await admin.storage.from("invitation-assets").remove([retryPath])).error);
    assert.equal(await uploadInvitationImage(client, owner, invitation, retryImage, new Blob(["retry"], { type: "image/png" })), retryPath);
    assert.ifError((await client.from("invitations").update({ content: { failedMusic } }).eq("id", invitation)).error);
    await assert.rejects(uploadInvitationMusic(client, owner, invitation, failedMusic, new Blob(["bad"], { type: "audio/flac" })), /Không đồng bộ/);
    assert.equal(sql(`select object_name is null from public.invitation_draft_assets where invitation_id='${invitation}' and asset_key='${failedMusic}'`), "t");
    assert.equal(await uploadInvitationMusic(client, owner, invitation, failedMusic, new Blob(["retry"], { type: "audio/mpeg" })), failedMusicPath);
    const outsider = await admin.auth.admin.createUser({ email: `other-${randomUUID()}@example.test`, password, email_confirm: true });
    assert.ifError(outsider.error);
    const otherClient = createClient(config.API_URL, config.ANON_KEY, options);
    assert.ifError((await otherClient.auth.signInWithPassword({ email: outsider.data.user.email, password })).error);
    assert.ok((await otherClient.rpc("register_invitation_asset_identity", {
      p_invitation_id: invitation, p_asset_key: image, p_object_name: imgPath,
    })).error);
    assert.ifError((await admin.auth.admin.deleteUser(outsider.data.user.id)).error);
  } finally {
    restoreFetch();
    sql(`delete from public.invitation_asset_identities where invitation_id='${invitation}';
      delete from public.invitations where id='${invitation}'`);
    assert.ifError((await admin.storage.from("invitation-assets").remove([imgPath, audioPath, signedPath, earlyMusicPath, retryPath, failedMusicPath])).error);
    assert.ifError((await admin.auth.admin.deleteUser(owner)).error);
  }
});
