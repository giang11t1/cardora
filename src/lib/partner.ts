import { z } from "zod";

export const partnerStatusSchema = z.enum(["pending", "active", "rejected", "suspended"]);
export const partnerRoleSchema = z.enum(["owner", "manager", "designer", "sales"]);
export type PartnerRole = z.infer<typeof partnerRoleSchema>;
export const partnerTermsVersion = "foundation-v1";
const website = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;
  try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) && !!url.hostname && !url.username && !url.password && !/\s/.test(value); }
  catch { return false; }
});
export const partnerRegistrationSchema = z.object({
  studioName: z.string().trim().min(2).max(160),
  contactName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().regex(/^[+0-9 ().-]{6,32}$/).refine((value) => /[0-9]/.test(value)),
  website: website.default(""),
  acceptTerms: z.literal(true),
}).strict();
export const partnerSettingsSchema = partnerRegistrationSchema.omit({ acceptTerms: true }).extend({
  partnerId: z.string().uuid(),
}).strict();
export const partnerReviewSchema = z.object({
  partnerId: z.string().uuid(), action: z.enum(["approve", "reject", "suspend"]),
  reason: z.string().trim().max(1000).default(""),
}).strict().refine((input) => input.action === "approve" || input.reason.length > 0);
export const partnerSchema = z.object({
  id: z.string().uuid(), studio_name: z.string(), referral_code: z.string(),
  contact_name: z.string(), contact_email: z.string(), contact_phone: z.string(), website_url: z.string().nullable(),
  logo_url: z.string().nullable(), status: partnerStatusSchema, created_by: z.string().uuid(),
  created_at: z.string(), updated_at: z.string(), terms_version: z.string(), terms_accepted_at: z.string(),
  approved_by: z.string().uuid().nullable(), approved_at: z.string().nullable(),
  rejected_by: z.string().uuid().nullable(), rejected_at: z.string().nullable(), rejection_reason: z.string().nullable(),
  suspended_by: z.string().uuid().nullable(), suspended_at: z.string().nullable(), suspension_reason: z.string().nullable(),
});
export type Partner = z.infer<typeof partnerSchema>;
export const partnerMembershipSchema = z.object({ partner_id: z.string().uuid(), role: partnerRoleSchema });
export type PartnerMembership = z.infer<typeof partnerMembershipSchema>;
export const partnerStatusLabels: Record<Partner["status"], string> = {
  pending: "Chờ phê duyệt", active: "Đang hoạt động", rejected: "Đã từ chối", suspended: "Đã tạm ngưng",
};
export const partnerRoleLabels: Record<PartnerRole, string> = {
  owner: "Chủ Studio", manager: "Quản lý", designer: "Thiết kế", sales: "Nhân viên kinh doanh",
};
