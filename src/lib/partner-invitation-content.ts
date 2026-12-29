import { getTemplate } from "./catalog";
import { freshInvitationWedding } from "./wedding-drafts";
import { createInitialDraft, applyDraft } from "./draft";
import { cloudContentSchema } from "./cloud-invitation";
import { defaultPresentation } from "./wedding-document";
import { partnerCustomerSchema, type PartnerCustomer } from "./partner-customers";
import { reunionCloudContentSchema } from "./cloud-invitation";
import { defaultReunionContent } from "./reunion-content";

export function createPartnerInvitationContent(templateId: string, invitationId: string, customer: PartnerCustomer) {
  const template = getTemplate(templateId);
  if (!template) throw new Error("Mẫu thiệp không tồn tại.");
  const parsedCustomer = partnerCustomerSchema.parse(customer);
  if (template.slug === "the-reunion") {
    if (parsedCustomer.customer_type !== "reunion") throw new Error("Mẫu thiệp không phù hợp với loại khách hàng.");
    return { content: reunionCloudContentSchema.parse({ version: 1, reunion: {
      ...defaultReunionContent(), organizerName: parsedCustomer.organizer_name,
      organizerContact: parsedCustomer.phone ?? parsedCustomer.email ?? "",
    } }), theme: defaultPresentation(template.slug) };
  }
  if (parsedCustomer.customer_type !== "wedding") throw new Error("Mẫu thiệp không phù hợp với loại khách hàng.");
  const initial = { ...freshInvitationWedding(template), id: invitationId };
  const draft = { ...createInitialDraft(initial), brideName: parsedCustomer.bride_name, groomName: parsedCustomer.groom_name,
    ...(parsedCustomer.wedding_date ? { date: parsedCustomer.wedding_date } : {}) };
  const wedding = applyDraft(initial, draft);
  return { content: cloudContentSchema.parse({ version: 1, wedding, draft, artwork: null, images: {} }),
    theme: defaultPresentation(template.slug) };
}
