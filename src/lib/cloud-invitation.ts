import { z } from "zod";
import { draftSchema } from "./wedding-draft-schema";
import { savedArtworkSchema } from "./atelier";
import { invitationImageOverridesSchema } from "./invitation-images";
import { weddingDataSchema } from "./wedding-drafts";
import { weddingPresentationSchema } from "./wedding-document";

export const cloudContentSchema = z.object({
  version: z.literal(1),
  wedding: weddingDataSchema,
  draft: draftSchema,
  artwork: savedArtworkSchema,
  images: invitationImageOverridesSchema,
});
export const cloudRowSchema = z.object({
  id: z.string().uuid(),
  owner_id: z.string().uuid(),
  template_id: z.string(),
  title: z.string(),
  content: cloudContentSchema,
  theme_configuration: weddingPresentationSchema,
  updated_at: z.string(),
  draft_revision: z.string().optional(),
});
export type CloudContent = z.infer<typeof cloudContentSchema>;
export type CloudIdentity = { id: string; ownerId: string; updatedAt: string; draftRevision?: string; editorRevision?: string };

export function canonicalJson(value: unknown): string {
  const normalize = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, normalize(child)]));
    return item;
  };
  return JSON.stringify(normalize(value));
}
