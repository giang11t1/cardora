import { z } from "zod";

const date = z.string().refine((value) => Number.isFinite(Date.parse(value)));
export const lifecycleSchema = z.object({
  invitationId: z.string().uuid(),
  source: z.enum(["payment", "development", "legacy", "none"]),
  entitlementStatus: z.enum(["active", "expired", "revoked"]).nullable(),
  plan: z.enum(["basic", "premium", "luxury"]).nullable(),
  amount: z.number().int().positive().nullable(),
  publishedAt: date.nullable(),
  validFrom: date.nullable(),
  expiresAt: date.nullable(),
  pending: z.boolean(),
  processing: z.boolean(),
});
export type InvitationLifecycle = z.infer<typeof lifecycleSchema>;

export function lifecycleDisplay(item: InvitationLifecycle, status: "draft" | "published", now: number) {
  const expires = item.expiresAt ? Date.parse(item.expiresAt) : null;
  const expired = item.source === "payment" && (item.entitlementStatus !== "active" || expires === null || expires <= now);
  const label = status === "draft" ? item.pending ? "Chờ thanh toán" : "Bản nháp" : item.source === "payment" && item.entitlementStatus === "revoked" ? "Không khả dụng" : expired ? "Đã hết hạn" : "Đang hoạt động";
  const start = item.validFrom ? Date.parse(item.validFrom) : null;
  const remaining = expires === null ? null : Math.max(0, Math.ceil((expires - now) / 86400000));
  const progress = expires !== null && start !== null && expires > start
    ? Math.max(0, Math.min(100, (expires - now) / (expires - start) * 100)) : null;
  return { label, expired, remaining, progress, canShare: status === "published" && !expired };
}
