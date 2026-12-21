"use client";

export async function verifyUploadedAsset(invitationId: string, assetKey: string, size: number, sha256: string, signal?: AbortSignal) {
  const response = await fetch(`/api/invitations/${invitationId}/assets/verify`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ assetKey, size, sha256 }), signal,
  });
  if (!response.ok) throw new Error("Không bảo vệ được tệp đã tải hoặc tệp không khớp. Vui lòng thử lại.");
}
