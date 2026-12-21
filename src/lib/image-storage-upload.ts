"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_STORED_IMAGE_BYTES, assertImageNotCancelled } from "./image-upload-policy.ts";
import { supabaseConfig } from "./supabase/config.ts";
import { verifyUploadedAsset } from "./asset-verification-client.ts";

const inFlight = new Map<string, { digest: string; task: Promise<string> }>();
const fingerprint = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).map((byte) => byte.toString(16).padStart(2, "0")).join("");

export function uploadSignedImage(url: string, path: string, blob: Blob, digest: string, options: { signal?: AbortSignal; onProgress?: (percent: number) => void } = {}): Promise<void> {
  const config = supabaseConfig();
  const target = new URL(url);
  if (!config || target.origin !== new URL(config.url).origin || target.pathname !== `/storage/v1/object/upload/sign/invitation-assets/${path}` || !target.searchParams.get("token")) throw new Error("Địa chỉ tải ảnh không hợp lệ.");
  assertImageNotCancelled(options.signal);
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const cleanup = () => {
      options.signal?.removeEventListener("abort", cancel);
      request.onload = request.onerror = request.onabort = request.ontimeout = null;
      request.upload.onprogress = null;
    };
    const cancel = () => request.abort();
    const fail = (error: Error) => { cleanup(); reject(error); };
    request.open("PUT", target.href);
    request.setRequestHeader("apikey", config.key);
    request.setRequestHeader("x-upsert", "false");
    request.timeout = 120000;
    request.upload.onprogress = (event) => { if (event.lengthComputable) options.onProgress?.(Math.min(99, Math.round(event.loaded / event.total * 100))); };
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) { fail(new Error("Không thể tải ảnh. Vui lòng thử lại.")); return; }
      cleanup(); resolve();
    };
    request.onerror = request.ontimeout = () => fail(new Error("Không thể tải ảnh. Vui lòng thử lại."));
    request.onabort = () => fail(new DOMException("Đã hủy tải ảnh.", "AbortError"));
    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append("metadata", JSON.stringify({ image_pipeline_version: 1, sha256: digest }));
    body.append("", blob, path.split("/").at(-1));
    options.signal?.addEventListener("abort", cancel, { once: true });
    try { request.send(body); }
    catch (error) { fail(new Error("Không thể tải ảnh. Vui lòng thử lại.", { cause: error })); }
  });
}

/** Stable paths make retries idempotent without overwriting an existing object. */
export async function uploadInvitationImage(client: SupabaseClient, ownerId: string, invitationId: string, assetId: string, blob: Blob, options: { signal?: AbortSignal; onProgress?: (percent: number) => void } = {}) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const id = assetId.replace(/^local-image:/, "");
  if (!assetId.startsWith("local-image:") || !uuid.test(id) || !uuid.test(ownerId) || !uuid.test(invitationId)) throw new Error("Tham chiếu ảnh không hợp lệ.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type) || !blob.size || blob.size > MAX_STORED_IMAGE_BYTES) throw new Error("Ảnh chưa được tối ưu hoặc vượt giới hạn lưu trữ.");
  assertImageNotCancelled(options.signal);
  const { data: { user }, error } = await client.auth.getUser();
  if (error || user?.id !== ownerId) throw new Error("Bạn không có quyền tải ảnh cho thiệp này.");
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  const identity = await client.from("invitation_asset_identities").select("object_name")
    .eq("owner_id", ownerId).eq("invitation_id", invitationId).eq("asset_key", assetId).maybeSingle();
  if (identity.error) throw new Error("Không kiểm tra được ảnh đã lưu. Vui lòng thử lại.", { cause: identity.error });
  const path = identity.data?.object_name ?? `${ownerId}/${invitationId}/${id}.${ext}`;
  const digest = await fingerprint(blob);
  assertImageNotCancelled(options.signal);
  const active = inFlight.get(path);
  if (active) {
    if (active.digest !== digest) throw new Error("Ảnh lưu trữ không khớp bản nháp. Hãy tải lại ảnh mới.");
    const result = await active.task;
    assertImageNotCancelled(options.signal);
    options.onProgress?.(100);
    return result;
  }
  const task = (async () => {
    const bucket = client.storage.from("invitation-assets");
    const { error: reservationError } = await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: invitationId, p_asset_key: assetId, p_object_name: path,
    });
    if (reservationError) throw new Error("Không bảo vệ được ảnh đang tải. Vui lòng thử lại.", { cause: reservationError });
    const register = () => verifyUploadedAsset(invitationId, assetId, blob.size, digest, options.signal);
    options.onProgress?.(0);
    assertImageNotCancelled(options.signal);
    const info = await bucket.info(path);
    if (!info.error && info.data) { await register(); options.onProgress?.(100); return path; }
    if (info.error && String(info.error.status) !== "404" && String(info.error.statusCode) !== "404") throw new Error("Không kiểm tra được kho ảnh. Vui lòng thử lại.");
    assertImageNotCancelled(options.signal);
    try {
      if (typeof XMLHttpRequest === "function") {
        const signed = await bucket.createSignedUploadUrl(path, { upsert: false });
        if (signed.error || !signed.data) throw new Error("Không cấp được quyền tải ảnh. Vui lòng thử lại.", { cause: signed.error });
        await uploadSignedImage(signed.data.signedUrl, path, blob, digest, options);
      } else {
        const result = await bucket.upload(path, blob, { contentType: blob.type, upsert: false, metadata: { image_pipeline_version: 1, sha256: digest } });
        if (result.error) throw result.error;
      }
    } catch (failure) {
      assertImageNotCancelled(options.signal);
      // A timeout may occur after Storage committed the object; verify the exact bytes on retry.
      const check = await bucket.info(path);
      if (check.error || !check.data) throw new Error("Không thể tải ảnh. Vui lòng thử lại.", { cause: failure });
    }
    await register();
    options.onProgress?.(100);
    assertImageNotCancelled(options.signal);
    return path;
  })();
  inFlight.set(path, { digest, task });
  try { return await task; }
  finally { inFlight.delete(path); }
}
