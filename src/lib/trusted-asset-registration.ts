import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

type VerificationRequest = { invitationId: string; assetKey: string; size: number; sha256: string };
const maxBytes = 15 * 1024 * 1024;
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const assetKey = new RegExp(`^(local-image:|local:)${uuid}$`);
const invitationId = new RegExp(`^${uuid}$`);

export async function registerVerifiedAsset(admin: SupabaseClient, owner: string, input: unknown): Promise<Response> {
  if (!input || typeof input !== "object") return Response.json({ error: "Invalid asset request." }, { status: 400 });
  const { invitationId: id, assetKey: key, size, sha256 } = input as Partial<VerificationRequest>;
  const hasExpected = size !== undefined || sha256 !== undefined;
  if (typeof id !== "string" || !invitationId.test(id) || typeof key !== "string" || !assetKey.test(key)
    || (hasExpected && (!Number.isSafeInteger(size) || typeof size !== "number" || size < 1 || size > maxBytes
      || typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)))) {
    return Response.json({ error: "Invalid asset request." }, { status: 400 });
  }
  const { data, error } = await admin.rpc("asset_verification_target", { p_owner: owner, p_invitation: id, p_key: key });
  if (error) {
    console.error("[asset verification] Reservation lookup failed", { code: error.code });
    return Response.json({ error: "Could not verify asset reservation." }, { status: 503 });
  }
  const target = Array.isArray(data) && data.length === 1 ? data[0] : null;
  if (!target || target.bucket_id !== "invitation-assets" || !target.object_id
    || !Number.isSafeInteger(target.object_size) || target.object_size < 1 || target.object_size > maxBytes
    || (hasExpected ? target.object_size !== size : target.status !== "ready")) {
    return Response.json({ error: "Asset is missing or does not match the reservation." }, { status: 409 });
  }
  const expectedSize: number = target.object_size;
  if (target.verified_at) {
    if (target.verified_size !== expectedSize || (hasExpected && target.verified_sha256 !== sha256)) {
      return Response.json({ error: "Asset does not match the verified object." }, { status: 409 });
    }
    return Response.json({ ok: true });
  }
  const signed = await admin.storage.from(target.bucket_id).createSignedUrl(target.object_name, 60);
  if (signed.error || !signed.data?.signedUrl) {
    console.error("[asset verification] Could not sign Storage object", { message: signed.error?.message });
    return Response.json({ error: "Could not read the uploaded asset." }, { status: 503 });
  }
  let actualSize = 0;
  const hash = createHash("sha256");
  try {
    const response = await fetch(signed.data.signedUrl, { signal: AbortSignal.timeout(25000), redirect: "error", cache: "no-store" });
    if (!response.ok || !response.body) throw new Error("Storage object is unavailable");
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        actualSize += value.byteLength;
        if (actualSize > expectedSize || actualSize > maxBytes) {
          await reader.cancel();
          return Response.json({ error: "Asset length does not match." }, { status: 409 });
        }
        hash.update(value);
      }
    } finally { reader.releaseLock(); }
  } catch (failure) {
    console.error("[asset verification] Storage read failed", { message: failure instanceof Error ? failure.message : "unknown" });
    return Response.json({ error: "Could not read the uploaded asset." }, { status: 503 });
  }
  const actualHash = hash.digest("hex");
  if (actualSize !== expectedSize || (hasExpected && actualHash !== sha256)) {
    return Response.json({ error: "Asset bytes do not match." }, { status: 409 });
  }
  const result = await admin.rpc("complete_asset_verification", {
    p_owner: owner, p_invitation: id, p_key: key, p_object: target.object_id,
    p_size: actualSize, p_sha256: actualHash,
  });
  if (result.error) {
    console.error("[asset verification] Registration failed", { code: result.error.code });
    return Response.json({ error: "Could not register the uploaded asset." }, { status: 409 });
  }
  return Response.json({ ok: true });
}
