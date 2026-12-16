import { z } from "zod";
import { paymentStatusSchema, fulfillmentStatusSchema } from "./payment-history";

const date = z.string().datetime({ offset: true });
export const adminPaymentSchema = z.object({
  code: z.number().int().safe().positive(), customer: z.string(), invitation: z.string(),
  plan: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(),
  status: paymentStatusSchema, fulfillment: fulfillmentStatusSchema, createdAt: date, paidAt: date.nullable(),
  archived: z.boolean(), archiveCandidate: z.boolean(),
});
export const adminPaymentsSchema = z.object({
  items: z.array(adminPaymentSchema), total: z.number().int().nonnegative(), page: z.number().int().positive(),
  summary: z.object({ total: z.number(), paid: z.number(), pending: z.number(), cancelled: z.number(), expired: z.number(), awaiting: z.number() }),
});
export type AdminPayment = z.infer<typeof adminPaymentSchema>;

export function parsePaymentFilters(params: URLSearchParams) {
  const parsed = z.object({
    page: z.coerce.number().int().min(1).max(100000), q: z.string().trim().max(200),
    status: z.union([z.literal("all"), paymentStatusSchema]),
    fulfillment: z.union([z.literal("all"), fulfillmentStatusSchema]),
    plan: z.enum(["all", "basic", "premium", "luxury"]), from: z.string(), to: z.string(),
    archived: z.enum(["active", "archived"]),
  }).parse({
    page: params.get("page") ?? "1", q: params.get("q") ?? "", status: params.get("status") ?? "all",
    fulfillment: params.get("fulfillment") ?? "all", plan: params.get("plan") ?? "all",
    from: params.get("from") ?? "", to: params.get("to") ?? "", archived: params.get("archived") ?? "active",
  });
  const valid = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  };
  if ((parsed.from && !valid(parsed.from)) || (parsed.to && !valid(parsed.to)) || (parsed.from && parsed.to && parsed.from > parsed.to)) throw new Error("Khoảng ngày không hợp lệ");
  return {
    ...parsed,
    start: parsed.from ? new Date(`${parsed.from}T00:00:00+07:00`).toISOString() : null,
    end: parsed.to ? new Date(Date.parse(`${parsed.to}T00:00:00+07:00`) + 86400000).toISOString() : null,
  };
}
