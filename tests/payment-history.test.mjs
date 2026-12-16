import test from "node:test";
import assert from "node:assert/strict";
import { paymentHistorySchema, paymentLabels, fulfillmentLabels, formatPaymentAmount } from "../src/lib/payment-history.ts";

test("labels cover every stored payment and fulfillment state", () => {
  assert.deepEqual(Object.keys(paymentLabels).sort(), ["cancelled", "expired", "failed", "paid", "pending"]);
  assert.deepEqual(Object.keys(fulfillmentLabels).sort(), ["completed", "failed", "pending", "processing"]);
  assert.notEqual(paymentLabels.paid, fulfillmentLabels.completed);
  assert.equal(formatPaymentAmount(99000), "99.000đ");
});

test("history DTO rejects unknown statuses and invalid dates", () => {
  const item = { orderCode: 123, invitationName: "Thiệp", plan: "basic", amount: 99000, createdAt: "2026-01-01T00:00:00Z", paidAt: null, status: "pending", fulfillmentStatus: "pending" };
  const data = { items: [item], total: 1, page: 1, pageSize: 10, verifiedAmount: 0, verifiedCount: 0 };
  assert.equal(paymentHistorySchema.safeParse(data).success, true);
  assert.equal(paymentHistorySchema.safeParse({ ...data, items: [{ ...item, status: "refunded" }] }).success, false);
  assert.equal(paymentHistorySchema.safeParse({ ...data, items: [{ ...item, createdAt: "invalid" }] }).success, false);
});
