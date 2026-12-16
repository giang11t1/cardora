import { z } from "zod";

const date = z.string().datetime({ offset: true });
export const invitationAdminSchema = z.object({
  id: z.string().uuid(), title: z.string(), ownerName: z.string().nullable(), ownerEmail: z.string().nullable(),
  template: z.string(), status: z.enum(["draft", "published"]), slug: z.string().nullable(), createdAt: date,
  publishedAt: date.nullable(), source: z.enum(["payment", "development", "legacy", "none"]),
  plan: z.enum(["basic", "premium", "luxury"]).nullable(), entitlementStatus: z.enum(["active", "expired", "revoked"]).nullable(),
  expiresAt: date.nullable(), amount: z.number().int().positive().nullable(), paidAt: date.nullable(),
});
export const invitationAdminListSchema = z.object({
  items: z.array(invitationAdminSchema), page: z.number().int().positive(), total: z.number().int().nonnegative(),
  summary: z.object({ total: z.number(), draft: z.number(), published: z.number(), active: z.number(), expired: z.number(), development: z.number(), legacy: z.number() }),
});
export type AdminInvitation = z.infer<typeof invitationAdminSchema>;
export const invitationSourceLabels = { payment: "Trả phí", development: "Thử nghiệm", legacy: "Xuất bản trước đây", none: "Chưa có" } as const;
export function paidState(item: Pick<AdminInvitation, "source" | "entitlementStatus" | "expiresAt">, now: number) {
  if (item.source !== "payment") return null;
  if (item.entitlementStatus === "revoked") return "revoked";
  return item.entitlementStatus === "active" && item.expiresAt !== null && Date.parse(item.expiresAt) > now ? "active" : "expired";
}
