import { getTemplate } from "./catalog";
import { freshInvitationWedding } from "./wedding-drafts";
import { createInitialDraft, applyDraft } from "./draft";
import { cloudContentSchema } from "./cloud-invitation";
import { defaultPresentation } from "./wedding-document";
import type { PartnerCustomer } from "./partner-customers";

export function createPartnerInvitationContent(templateId: string, invitationId: string, customer: PartnerCustomer) {
  const template = getTemplate(templateId);
  if (!template) throw new Error("Mẫu thiệp không tồn tại.");
  const initial = { ...freshInvitationWedding(template), id: invitationId };
  const draft = { ...createInitialDraft(initial), brideName: customer.bride_name, groomName: customer.groom_name,
    ...(customer.wedding_date ? { date: customer.wedding_date } : {}) };
  const wedding = applyDraft(initial, draft);
  return { content: cloudContentSchema.parse({ version: 1, wedding, draft, artwork: null, images: {} }),
    theme: defaultPresentation(template.slug) };
}
