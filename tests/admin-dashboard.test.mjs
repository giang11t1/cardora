import test from "node:test";
import assert from "node:assert/strict";
import { aggregateDashboard, dashboardRange } from "../src/lib/admin-dashboard.ts";

const now = Date.parse("2026-12-14T05:00:00Z");
const order = (id, values = {}) => ({ id, user_id: "11111111-1111-4111-8111-111111111111", provider_order_code: 1, plan_key: "basic", amount: 99000, status: "paid", fulfillment_status: "completed", paid_at: "2026-12-13T17:00:00Z", ...values });
test("Vietnam date boundaries are inclusive of local days and reject invalid ranges", () => {
  const range = dashboardRange(new URLSearchParams("period=today"), now);
  assert.equal(new Date(range.start).toISOString(), "2026-12-13T17:00:00.000Z");
  assert.equal(new Date(range.end).toISOString(), "2026-12-14T17:00:00.000Z");
  assert.throws(() => dashboardRange(new URLSearchParams("period=custom&from=2026-02-30&to=2026-03-01"), now));
  assert.throws(() => dashboardRange(new URLSearchParams("period=custom&from=2024-01-01&to=2026-01-01"), now));
});
test("aggregates unique verified orders, keeps fulfillment separate and excludes out-of-range payments", () => {
  const first = order("1");
  const data = aggregateDashboard([first, first, order("2", { plan_key: "premium", amount: 199000, fulfillment_status: "failed" }), order("3", { status: "pending", paid_at: null }), order("4", { paid_at: "2026-12-14T17:00:00Z" })], [
    { invitation_id: "1", status: "active", expires_at: "2026-12-14T05:00:00Z" },
    { invitation_id: "2", status: "active", expires_at: "2026-12-15T05:00:00Z" },
    { invitation_id: "3", status: "revoked", expires_at: "2026-12-15T05:00:00Z" },
  ], now, dashboardRange(new URLSearchParams("period=today"), now));
  assert.equal(data.verifiedAmount, 298000); assert.equal(data.verifiedCount, 2);
  assert.equal(data.plans.basic.count, 1); assert.equal(data.plans.premium.count, 1);
  assert.equal(data.daily[0].date, "2026-12-14");
  assert.equal(data.pending, 1); assert.equal(data.awaitingFulfillment, 1);
  assert.equal(data.activePaid, 1); assert.equal(data.expiredPaid, 1);
});
test("archived payments remain in financial totals but not operational counts or recent list", () => {
  const data = aggregateDashboard([
    order("1", { deleted_at: "2026-12-14T01:00:00Z", fulfillment_status: "failed" }),
    order("2", { deleted_at: "2026-12-14T01:00:00Z", status: "pending", paid_at: null }),
  ], [], now, { start: null, end: null });
  assert.equal(data.verifiedAmount, 99000);
  assert.equal(data.verifiedCount, 1);
  assert.equal(data.awaitingFulfillment, 0);
  assert.equal(data.pending, 0);
  assert.equal(data.recent.length, 0);
});
