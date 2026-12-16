import { z } from "zod";
import { payosClient } from "@/lib/payos";
import { authorizePaymentTest } from "@/lib/payment-test-server";
import { TEST_PAYMENT_AMOUNT, verifyTestPaymentToken } from "@/lib/payment-test-token";

const requestSchema = z.object({
  orderCode: z.number().int().min(10_000_000_000_000).max(99_999_999_999_999),
  token: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export async function POST(request: Request) {
  const authorization = await authorizePaymentTest(request);
  if (authorization.error) return authorization.error;
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Expected JSON." }, { status: 415 });
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 1024) return Response.json({ error: "Request too large." }, { status: 413 });
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  const checksumKey = process.env.PAYOS_CHECKSUM_KEY;
  if (!checksumKey) return Response.json({ error: "Payment service is not configured." }, { status: 503 });
  if (!parsed.success || !verifyTestPaymentToken(authorization.user.id, parsed.data.orderCode, parsed.data.token, checksumKey)) {
    return Response.json({ error: "Payment not found." }, { status: 404 });
  }
  try {
    const payment = await payosClient().paymentRequests.get(parsed.data.orderCode);
    if (payment.orderCode !== parsed.data.orderCode || payment.amount !== TEST_PAYMENT_AMOUNT) {
      return Response.json({ error: "payOS returned an invalid payment." }, { status: 502 });
    }
    return Response.json({ status: payment.status, amountPaid: payment.amountPaid }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not check the payment status with payOS." }, { status: 502 });
  }
}
