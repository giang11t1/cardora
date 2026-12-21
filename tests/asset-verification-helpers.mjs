import { createHash } from "node:crypto";
import { registerVerifiedAsset } from "../src/lib/trusted-asset-registration.ts";

export async function registerAsset(admin, owner, invitation, key, blob) {
  const hash = createHash("sha256").update(Buffer.from(await blob.arrayBuffer())).digest("hex");
  return registerVerifiedAsset(admin, owner, { invitationId: invitation, assetKey: key, size: blob.size, sha256: hash });
}

export function installAssetVerificationFetch(admin, owner) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (typeof url === "string" && url.startsWith("/api/invitations/")) {
      const invitationId = url.split("/")[3];
      return registerVerifiedAsset(admin, owner, { ...JSON.parse(options.body), invitationId });
    }
    return original(url, options);
  };
  return () => { globalThis.fetch = original; };
}
