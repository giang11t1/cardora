import { applyDraft } from "./draft";
import type { WeddingData } from "./wedding";
import type { WeddingDraft } from "./wedding-draft-schema";

/** Materialize the saved draft once before validating and protecting a new payment snapshot. */
export function resolveEffectiveInvitation<T extends { content: { wedding: WeddingData; draft: WeddingDraft } }>(invitation: T): T {
  return {
    ...invitation,
    content: { ...invitation.content, wedding: applyDraft(invitation.content.wedding, invitation.content.draft) },
  };
}
