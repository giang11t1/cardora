"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyUploadedAsset } from "./asset-verification-client.ts";

export async function uploadInvitationMusic(client: SupabaseClient, ownerId: string, invitationId: string, assetId: string, blob: Blob) {
  const identity = await client.from("invitation_asset_identities").select("object_name")
    .eq("owner_id", ownerId).eq("invitation_id", invitationId).eq("asset_key", assetId).maybeSingle();
  if (identity.error) throw new Error("Không kiểm tra được nhạc đã lưu. Hãy thử lại.", { cause: identity.error });
  const ext = blob.type === "audio/wav" ? "wav" : blob.type === "audio/ogg" ? "ogg" : blob.type === "audio/mp4" ? "m4a" : "mp3";
  const path = identity.data?.object_name ?? `${ownerId}/${invitationId}/${assetId.slice("local:".length)}.${ext}`;
  const bucket = client.storage.from("invitation-assets");
  const { error: reservationError } = await client.rpc("reserve_invitation_asset_upload", {
    p_invitation_id: invitationId, p_asset_key: assetId, p_object_name: path,
  });
  if (reservationError) throw new Error("Không bảo vệ được nhạc đang tải. Hãy thử lại.", { cause: reservationError });
  const result = await bucket.upload(path, blob, { contentType: blob.type, upsert: false, metadata: { rights_confirmed: "true" } });
  if (result.error) {
    const existing = await bucket.info(path);
    if (existing.error || !existing.data) throw new Error("Không đồng bộ được nhạc. Hãy thử lại.", { cause: result.error });
  }
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await verifyUploadedAsset(invitationId, assetId, blob.size, digest);
  return path;
}
