import { applyDraft } from "./draft.ts";
import { planSupportsFeature, type PaymentPlanKey } from "./payment-plans.ts";
import type { WeddingData } from "./wedding";
import type { WeddingDraft } from "./wedding-draft-schema";
import type { WeddingDocument } from "./wedding-document";

/** Missing historical Guestbook flags inherit the original enabled default; false is preserved. */
export function normalizePublishedGuestbook(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const snapshot = value as Record<string, unknown>;
  if (!snapshot.content || typeof snapshot.content !== "object" || Array.isArray(snapshot.content)) return value;
  const content = snapshot.content as Record<string, unknown>;
  if (!content.wedding || typeof content.wedding !== "object" || Array.isArray(content.wedding)) return value;
  const wedding = content.wedding as Record<string, unknown>;
  const sections = wedding.sections && typeof wedding.sections === "object" && !Array.isArray(wedding.sections)
    ? wedding.sections as Record<string, unknown> : {};
  const guestbook = wedding.guestbook === undefined ? {} : wedding.guestbook;
  if (!guestbook || typeof guestbook !== "object" || Array.isArray(guestbook)) return value;
  return { ...snapshot, content: { ...content, wedding: {
    ...wedding,
    sections: { ...sections, guestbook: sections.guestbook === undefined ? true : sections.guestbook },
    guestbook: { enabled: true, entries: [], ...guestbook },
  } } };
}

export function resolvePublishedFeatures(wedding: WeddingData, draft: WeddingDraft, document: WeddingDocument, plan: PaymentPlanKey) {
  const data = applyDraft(wedding, draft);
  const guestbookEnabled = planSupportsFeature(plan, "guestManagement") && data.guestbook.enabled
    && wedding.sections.guestbook && data.sections.guestbook && document.liveWishes?.guestbookEnabled !== false;
  const rsvpEnabled = planSupportsFeature(plan, "rsvp") && data.rsvp.enabled && wedding.sections.rsvp && data.sections.rsvp;
  const giftEnabled = planSupportsFeature(plan, "weddingGiftQr") && wedding.sections.gift && data.sections.gift;
  return {
    wedding: {
      ...data,
      guestbook: { ...data.guestbook, enabled: guestbookEnabled, entries: [] },
      rsvp: { ...data.rsvp, enabled: rsvpEnabled },
      gift: { ...data.gift, enabled: giftEnabled && data.gift.enabled },
      sections: { ...data.sections, guestbook: guestbookEnabled, rsvp: rsvpEnabled, gift: giftEnabled },
    },
    draft: {
      ...draft,
      rsvpEnabled,
      visibleSections: draft.visibleSections.filter((section) =>
        section !== "guestbook" || guestbookEnabled).filter((section) =>
        section !== "rsvp" || rsvpEnabled).filter((section) => section !== "gift" || giftEnabled),
    },
    document: {
      ...document,
      ...(document.giftSettings ? { giftSettings: { ...document.giftSettings, enabled: giftEnabled && document.giftSettings.enabled } } : {}),
    },
  };
}
