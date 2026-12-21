import { z } from "zod";
import { cloudRowSchema } from "./cloud-invitation";
import { savedArtworkSchema } from "./atelier";
import { invitationImageOverridesSchema } from "./invitation-images";
import { weddingPresentationSchema } from "./wedding-document";
import { draftSchema } from "./wedding-draft-schema";
import { weddingDataSchema } from "./wedding-drafts";
import { projectPublicArtwork, projectPublicDraft, projectPublicImages, projectPublicPresentation, projectPublicWedding } from "./publication-allowlist";
import { assertAssetPathsMatch, rewriteAssetReferences, validateAssetMap } from "./publication-assets";


export const publishRequestSchema = z.object({
  slug: z.string().min(3).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  assetMap: z.record(z.string(), z.string()),
}).strict();

export function createPublicInvitationSnapshot(row: unknown, assetMap: Record<string, string>, options: { legacyBranding?: boolean; independentPublication?: boolean } = {}) {
  const invitation = cloudRowSchema.parse(row);
  const music = invitation.theme_configuration.music;
  if (invitation.content.wedding.music.enabled && music.enabled && music.trackId?.startsWith("local:") &&
    !/\.(?:mp3|wav|ogg|m4a)$/.test(assetMap[music.trackId] ?? "")) {
    throw new Error("Tệp nhạc tải lên không hợp lệ. Hãy tải lại tệp âm thanh trước khi xuất bản.");
  }
  const paths = validateAssetMap(assetMap, invitation.owner_id, invitation.id);
  const usedAssets = new Set<string>();
  rewriteAssetReferences(invitation.content, assetMap, usedAssets);
  rewriteAssetReferences(invitation.theme_configuration, assetMap, usedAssets);
  if (usedAssets.size !== paths.length || paths.some((path) => !usedAssets.has(path))) {
    throw new Error("The asset list must match the invitation's exact referenced files.");
  }

  const parsedWedding = weddingDataSchema.parse(invitation.content.wedding);
  const wedding = weddingDataSchema.parse(projectPublicWedding(parsedWedding, crypto.randomUUID(), options.independentPublication));
  if (parsedWedding.gift?.demo && !invitation.theme_configuration.giftSettings) wedding.gift.enabled = false;
  const draft = draftSchema.parse(projectPublicDraft(invitation.content.draft, options.independentPublication));
  const artwork = invitation.content.artwork ? savedArtworkSchema.parse(projectPublicArtwork(invitation.content.artwork)) : null;
  const images = invitationImageOverridesSchema.parse(projectPublicImages(invitation.content.images));
  const safePresentation = weddingPresentationSchema.parse({
    ...projectPublicPresentation(invitation.theme_configuration, options.independentPublication),
    ...(!options.legacyBranding ? { brandingPolicyVersion: 1 } : {}),
  });

  const validatedSnapshot = {
    version: 1 as const,
    title: invitation.title,
    content: { version: 1 as const, wedding, draft, artwork, images },
    theme_configuration: safePresentation,
  };
  const snapshot = rewriteAssetReferences(validatedSnapshot, assetMap, new Set<string>()) as typeof validatedSnapshot;
  const snapshotPaths = new Set<string>();
  const collectPaths = (value: unknown) => {
    if (typeof value === "string" && value.startsWith("storage://")) snapshotPaths.add(value.slice(10));
    else if (Array.isArray(value)) value.forEach(collectPaths);
    else if (value && typeof value === "object") Object.values(value).forEach(collectPaths);
  };
  collectPaths(snapshot);
  assertAssetPathsMatch(snapshotPaths, usedAssets);
  return {
    snapshot,
    assetPaths: [...snapshotPaths],
  };
}
