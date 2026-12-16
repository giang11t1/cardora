import test from "node:test";
import assert from "node:assert/strict";
import { paidState } from "../src/lib/admin-invitations.ts";

test("paid status uses the strict UTC expiration boundary and preserves revocation", () => {
  const expiresAt = "2026-01-01T00:00:00Z";
  const item = { source: "payment", entitlementStatus: "active", expiresAt };
  assert.equal(paidState(item, Date.parse(expiresAt) - 1), "active");
  assert.equal(paidState(item, Date.parse(expiresAt)), "expired");
  assert.equal(paidState({ ...item, entitlementStatus: "revoked" }, Date.parse(expiresAt) - 1), "revoked");
  assert.equal(paidState({ ...item, source: "development" }, Date.parse(expiresAt)), null);
});
