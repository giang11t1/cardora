import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export const TEST_PAYMENT_AMOUNT = 2000;

export function createTestOrderCode() {
  return randomInt(10_000_000_000_000, 100_000_000_000_000);
}

export function testPaymentToken(userId: string, orderCode: number, checksumKey: string) {
  return createHmac("sha256", checksumKey)
    .update(`cardora-payment-test:v1:${userId}:${orderCode}`)
    .digest("hex");
}

export function verifyTestPaymentToken(userId: string, orderCode: number, token: string, checksumKey: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(token, "hex"), Buffer.from(testPaymentToken(userId, orderCode, checksumKey), "hex"));
}
