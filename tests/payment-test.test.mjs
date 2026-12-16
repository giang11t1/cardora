import test from "node:test";
import assert from "node:assert/strict";
import { createTestOrderCode, TEST_PAYMENT_AMOUNT, testPaymentToken, verifyTestPaymentToken } from "../src/lib/payment-test-token.ts";

test("test orders use a safe positive integer and the fixed 2,000 VND amount", () => {
  const codes = new Set(Array.from({ length: 1000 }, createTestOrderCode));
  assert.equal(codes.size, 1000);
  for (const code of codes) assert.ok(Number.isSafeInteger(code) && code >= 10_000_000_000_000 && code <= 99_999_999_999_999);
  assert.equal(TEST_PAYMENT_AMOUNT, 2000);
});

test("status proof binds a test order to its owner and secret", () => {
  const token = testPaymentToken("owner", 12345678901234, "test-key");
  assert.equal(verifyTestPaymentToken("owner", 12345678901234, token, "test-key"), true);
  assert.equal(verifyTestPaymentToken("other", 12345678901234, token, "test-key"), false);
  assert.equal(verifyTestPaymentToken("owner", 12345678901235, token, "test-key"), false);
  assert.equal(verifyTestPaymentToken("owner", 12345678901234, token, "other-key"), false);
  assert.equal(verifyTestPaymentToken("owner", 12345678901234, "bad", "test-key"), false);
});
