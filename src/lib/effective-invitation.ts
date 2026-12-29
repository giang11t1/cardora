import { applyDraft } from "./draft";
import type { WeddingData } from "./wedding";
import type { WeddingDraft } from "./wedding-draft-schema";
import type { ReunionContent } from "./reunion-content";

/** Materialize the saved draft once before validating and protecting a new payment snapshot. */
export function resolveEffectiveInvitation<T extends { content: { wedding: WeddingData; draft: WeddingDraft } | { reunion: ReunionContent } }>(invitation: T): T {
  if ("reunion" in invitation.content) return invitation;
  return {
    ...invitation,
    content: { ...invitation.content, wedding: applyDraft(invitation.content.wedding, invitation.content.draft) },
  };
}
