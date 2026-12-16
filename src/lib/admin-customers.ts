import { z } from "zod";

const date = z.string().datetime({ offset: true });
export const customerSchema = z.object({
  id: z.string().uuid(), name: z.string().nullable(), email: z.string().nullable(),
  registeredAt: date, lastSignIn: date.nullable(),
  invitations: z.number().int().nonnegative(), drafts: z.number().int().nonnegative(),
  published: z.number().int().nonnegative(), paidCount: z.number().int().nonnegative(), paidAmount: z.number().int().nonnegative().safe(),
});
export const customerListSchema = z.object({
  items: z.array(customerSchema), total: z.number().int().nonnegative(), page: z.number().int().positive(),
  summary: z.object({ total: z.number(), recent: z.number(), paid: z.number(), unpaid: z.number() }),
});
export const customerDetailSchema = z.object({
  customer: customerSchema,
  invitations: z.array(z.object({ id: z.string().uuid(), title: z.string(), status: z.enum(["draft", "published"]) })),
  payments: z.array(z.object({ code: z.number().int().safe().positive(), plan: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(), status: z.enum(["pending", "paid", "cancelled", "expired", "failed"]), fulfillment: z.enum(["pending", "processing", "completed", "failed"]), paidAt: date.nullable() })),
  entitlements: z.array(z.object({ invitationId: z.string().uuid(), plan: z.string(), status: z.enum(["active", "expired", "revoked"]), expiresAt: date })),
});

export function customerDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Invalid date");
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) throw new Error("Invalid date");
  return Date.parse(`${value}T00:00:00+07:00`);
}
