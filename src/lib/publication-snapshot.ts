import { z } from "zod";
import { categoryAwareCloudRowSchema, type CloudContent } from "./cloud-invitation";
import { reunionContentSchema } from "./reunion-content";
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
  const invitation = categoryAwareCloudRowSchema.parse(row);
  const music = invitation.theme_configuration.music;
  if (("reunion" in invitation.content || invitation.content.wedding.music.enabled) && music.enabled && music.trackId?.startsWith("local:") &&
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

  const safePresentation = weddingPresentationSchema.parse({
    ...projectPublicPresentation(invitation.theme_configuration),
    ...(!options.legacyBranding ? { brandingPolicyVersion: 1 } : {}),
  });
  const content = "reunion" in invitation.content ? {
    version: 1 as const, reunion: reunionContentSchema.parse(invitation.content.reunion),
  } : publicWeddingContent(invitation.content, invitation.theme_configuration, options.independentPublication);
  const validatedSnapshot = {
    version: 1 as const, title: invitation.title, content, theme_configuration: safePresentation,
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
  return { snapshot, assetPaths: [...snapshotPaths] };
}

function publicWeddingContent(content: CloudContent, theme: z.infer<typeof weddingPresentationSchema>, independentPublication?: boolean) {
  const parsedWedding = weddingDataSchema.parse(content.wedding);
  const wedding = weddingDataSchema.parse(projectPublicWedding(parsedWedding, crypto.randomUUID(), independentPublication));
  if (!independentPublication) {
    // The legacy publisher's allowlist requires an empty, disabled guestbook.
    wedding.guestbook.enabled = false;
    wedding.sections.guestbook = false;
  }
  if (parsedWedding.gift?.demo && !theme.giftSettings) wedding.gift.enabled = false;
  return { version: 1 as const, wedding, draft: draftSchema.parse(projectPublicDraft(content.draft)),
    artwork: content.artwork ? savedArtworkSchema.parse(projectPublicArtwork(content.artwork)) : null,
    images: invitationImageOverridesSchema.parse(projectPublicImages(content.images)) };
}
