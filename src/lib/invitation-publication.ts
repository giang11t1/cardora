import { z } from "zod";
import { isValidWeddingSlug } from "./wedding-slug.ts";

export const publicationStateSchema = z.object({
  invitationId: z.string().uuid(),
  status: z.enum(["draft", "published"]),
  slug: z.string().nullable(),
  updatedAt: z.string(),
  draftRevision: z.string(),
  publishedRevision: z.string().nullable(),
  plan: z.enum(["basic", "premium", "luxury"]).nullable(),
  expiresAt: z.string().nullable(),
  paid: z.boolean(),
  expired: z.boolean(),
  bilingual: z.boolean().default(false),
});
export type InvitationPublicationState = z.infer<typeof publicationStateSchema>;
export const republicationRequestSchema = z.object({
  slug: z.string().refine(isValidWeddingSlug),
  assetMap: z.record(z.string(), z.string()),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  expectedDraftRevision: z.string().datetime({ offset: true }).optional(),
}).strict();
export const republicationResultSchema = z.object({
  slug: z.string().refine(isValidWeddingSlug),
  previousSlug: z.string().nullable(),
  updatedAt: z.string(),
  draftRevision: z.string(),
  publishedRevision: z.string(),
});
export type RepublicationResult = z.infer<typeof republicationResultSchema>;

export function editorPublicationLabel(state: InvitationPublicationState | null, localChanges: boolean, busy: boolean) {
  if (busy) return "Đang xuất bản...";
  if (state?.expired) return "Thiệp mời đã hết thời hạn hiển thị";
  if (state?.status !== "published") return "Xuất bản";
  return localChanges || state.draftRevision !== state.publishedRevision ? "Xuất bản lại" : "Xem thiệp cưới";
}
