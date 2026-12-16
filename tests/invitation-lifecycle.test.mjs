import test from "node:test";
import assert from "node:assert/strict";
import { lifecycleDisplay, lifecycleSchema } from "../src/lib/invitation-lifecycle.ts";

const start = Date.parse("2026-01-01T00:00:00Z");
const expiration = Date.parse("2026-04-01T00:00:00Z");
const paid = {
  invitationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  source: "payment", entitlementStatus: "active", plan: "basic", amount: 99000,
  publishedAt: new Date(start).toISOString(), validFrom: new Date(start).toISOString(),
  expiresAt: new Date(expiration).toISOString(), pending: false, processing: false,
};

test("paid status uses the exact expiration boundary and clamps validity", () => {
  assert.equal(lifecycleDisplay(paid, "published", expiration - 1).label, "Đang hoạt động");
  assert.equal(lifecycleDisplay(paid, "published", expiration - 1).remaining, 1);
  assert.equal(lifecycleDisplay(paid, "published", expiration).label, "Đã hết hạn");
  assert.equal(lifecycleDisplay(paid, "published", expiration).canShare, false);
  assert.equal(lifecycleDisplay(paid, "published", start - 1).progress, 100);
  assert.equal(lifecycleDisplay(paid, "published", expiration + 1).progress, 0);
  assert.equal(lifecycleDisplay({ ...paid, validFrom: paid.expiresAt }, "published", start).progress, null);
});

test("draft, pending, revoked, legacy, and development states stay distinct", () => {
  assert.equal(lifecycleDisplay({ ...paid, pending: true }, "draft", start).label, "Chờ thanh toán");
  assert.equal(lifecycleDisplay({ ...paid, processing: true }, "draft", start).label, "Bản nháp");
  assert.equal(lifecycleDisplay({ ...paid, entitlementStatus: "revoked" }, "published", start).canShare, false);
  for (const source of ["legacy", "development"]) {
    assert.equal(lifecycleDisplay({ ...paid, source, expiresAt: null, entitlementStatus: null }, "published", expiration).canShare, true);
  }
});

test("unavailable verified amounts stay unavailable and malformed dates are rejected", () => {
  assert.equal(lifecycleSchema.parse({ ...paid, amount: null }).amount, null);
  assert.equal(lifecycleSchema.safeParse({ ...paid, expiresAt: "invalid" }).success, false);
});
