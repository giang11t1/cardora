import { z } from "zod";

export const dashboardOrderSchema = z.object({
  id: z.string().uuid(), user_id: z.string().uuid(), provider_order_code: z.number().int().safe().positive(),
  plan_key: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(),
  status: z.enum(["pending", "paid", "cancelled", "expired", "failed"]),
  fulfillment_status: z.enum(["pending", "processing", "completed", "failed"]),
  paid_at: z.string().datetime({ offset: true }).nullable(), deleted_at: z.string().datetime({ offset: true }).nullable().optional(),
});
export type DashboardOrder = z.infer<typeof dashboardOrderSchema>;
export const dashboardEntitlementSchema = z.object({
  invitation_id: z.string().uuid(), status: z.enum(["active", "expired", "revoked"]), expires_at: z.string().datetime({ offset: true }),
});
export type DashboardEntitlement = z.infer<typeof dashboardEntitlementSchema>;

const dayMs = 86400000;
const vnOffset = 7 * 3600000;
const dayKey = (time: number) => new Date(time + vnOffset).toISOString().slice(0, 10);
const dayStart = (day: string) => Date.parse(`${day}T00:00:00+07:00`);
export function dashboardRange(params: URLSearchParams, now: number) {
  const period = params.get("period") ?? "30d";
  const today = dayKey(now);
  const end = dayStart(today) + dayMs;
  if (period === "all") return { start: null, end: null };
  if (period === "custom") {
    const from = params.get("from") ?? "", to = params.get("to") ?? "";
    const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dayStart(value)) && dayKey(dayStart(value)) === value;
    if (!valid(from) || !valid(to) || from > to || dayStart(to) - dayStart(from) > 366 * dayMs) throw new Error("Khoảng ngày không hợp lệ (tối đa 367 ngày).");
    return { start: dayStart(from), end: dayStart(to) + dayMs };
  }
  if (period === "today") return { start: dayStart(today), end };
  if (period === "7d" || period === "30d") return { start: dayStart(today) - (period === "7d" ? 6 : 29) * dayMs, end };
  if (period === "month") return { start: dayStart(`${today.slice(0, 7)}-01`), end };
  throw new Error("Bộ lọc ngày không hợp lệ.");
}

export function aggregateDashboard(orders: DashboardOrder[], entitlements: DashboardEntitlement[], now: number, range: { start: number | null; end: number | null }) {
  const unique = new Map(orders.map((order) => [order.id, order]));
  const all = [...unique.values()];
  const selected = all.filter((order) => order.status === "paid" && order.paid_at !== null && (range.start === null || Date.parse(order.paid_at) >= range.start) && (range.end === null || Date.parse(order.paid_at) < range.end));
  const plans = { basic: { amount: 0, count: 0 }, premium: { amount: 0, count: 0 }, luxury: { amount: 0, count: 0 } };
  const days = new Map<string, { date: string; amount: number; count: number }>();
  for (const order of selected) {
    plans[order.plan_key].amount += order.amount;
    plans[order.plan_key].count++;
    const date = dayKey(Date.parse(order.paid_at!));
    const day = days.get(date) ?? { date, amount: 0, count: 0 };
    day.amount += order.amount; day.count++; days.set(date, day);
  }
  const total = selected.reduce((sum, order) => sum + order.amount, 0);
  if (!Number.isSafeInteger(total)) throw new Error("Tổng tiền vượt giới hạn an toàn.");
  return {
    verifiedAmount: total, verifiedCount: selected.length, plans,
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    pending: all.filter((order) => !order.deleted_at && order.status === "pending").length,
    awaitingFulfillment: all.filter((order) => !order.deleted_at && order.status === "paid" && order.fulfillment_status !== "completed").length,
    activePaid: entitlements.filter((entry) => entry.status === "active" && Date.parse(entry.expires_at) > now).length,
    expiredPaid: entitlements.filter((entry) => entry.status === "expired" || (entry.status === "active" && Date.parse(entry.expires_at) <= now)).length,
    recent: all.filter((order) => !order.deleted_at && (order.status !== "paid" || (order.paid_at !== null && (range.start === null || Date.parse(order.paid_at) >= range.start) && (range.end === null || Date.parse(order.paid_at) < range.end)))).slice(0, 10),
  };
}
