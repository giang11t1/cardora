import { z } from "zod";
export const partnerCustomerSchema = z.object({
  id: z.string().uuid(), partner_id: z.string().uuid(), bride_name: z.string(), groom_name: z.string(),
  phone: z.string().nullable(), email: z.string().nullable(), wedding_date: z.string().nullable(),
  notes: z.string(), archived: z.boolean(), created_at: z.string(), updated_at: z.string(),
});
export type PartnerCustomer = z.infer<typeof partnerCustomerSchema>;
export const partnerReferredCustomerSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  attributedAt: z.string().datetime({ offset: true }).nullable(),
  expiresAt: z.string().datetime({ offset: true }).nullable(),
  eligibleSales: z.number().int().safe().nonnegative(),
  earnedCommissions: z.number().int().safe().nonnegative(),
  attributedOrders: z.number().int().safe().nonnegative(),
}).strict();
const count = z.number().int().safe().nonnegative();
export const partnerInventorySchema = z.object({
  referrals: z.array(partnerReferredCustomerSchema),
  customerInvitationCounts: z.record(z.string().uuid(), count),
  counts: z.object({
    customers: count, invitations: count, directCustomers: count, referredCustomers: count,
    directInvitations: count, referredInvitations: count,
  }).strict().refine((value) => value.customers === value.directCustomers + value.referredCustomers
    && value.invitations === value.directInvitations + value.referredInvitations),
  referredInvitations: z.array(z.object({
    id: z.string().regex(/^[a-f0-9]{32}$/), plan: z.enum(["basic", "premium", "luxury"]),
    status: z.enum(["published", "expired", "unpublished"]),
    purchasedAt: z.string().datetime({ offset: true }),
    eligibleSales: count, earnedCommissions: count,
  }).strict()),
}).strict().refine((value) => value.counts.referredInvitations === value.referredInvitations.length
  && value.counts.referredCustomers === value.referrals.length
  && Object.values(value.customerInvitationCounts).reduce((sum, amount) => sum + amount, 0) === value.counts.directInvitations
  && new Set(value.referrals.map((item) => item.id)).size === value.referrals.length
  && new Set(value.referredInvitations.map((item) => item.id)).size === value.referredInvitations.length);
export type PartnerCounts = z.infer<typeof partnerInventorySchema>["counts"];
export type PartnerInventory = z.infer<typeof partnerInventorySchema>;
export const partnerInvitationLinkSchema = z.object({
  invitation_id: z.string().uuid(), partner_id: z.string().uuid(), customer_id: z.string().uuid(), created_at: z.string(),
});
export type PartnerInvitationLink = z.infer<typeof partnerInvitationLinkSchema>;
export const partnerCustomerRequestSchema = z.object({
  id: z.string().uuid(), brideName: z.string().trim().min(1).max(100), groomName: z.string().trim().min(1).max(100),
  phone: z.string().trim().refine((value) => !value || /^[+0-9 ().-]{6,32}$/.test(value)),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]),
  weddingDate: z.union([z.literal(""), z.iso.date()]), notes: z.string().max(2000),
  archived: z.boolean(), create: z.boolean(),
}).strict();
export const partnerInvitationRequestSchema = z.object({
  customerId: z.string().uuid(), invitationId: z.string().uuid(), template: z.string().min(1).max(100),
}).strict();
