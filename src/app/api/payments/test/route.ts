import { payosClient } from "@/lib/payos";
import { authorizePaymentTest } from "@/lib/payment-test-server";
import { createTestOrderCode, TEST_PAYMENT_AMOUNT, testPaymentToken } from "@/lib/payment-test-token";
import { configuredSiteOrigin } from "@/lib/site-metadata";

export async function POST(request: Request) {
  const authorization = await authorizePaymentTest(request);
  if (authorization.error) return authorization.error;

  const checksumKey = process.env.PAYOS_CHECKSUM_KEY;
  let returnUrl: URL;
  try {
    if (!checksumKey) throw new Error("Missing payment configuration.");
    returnUrl = new URL("/payment-test", configuredSiteOrigin());
    if (!["http:", "https:"].includes(returnUrl.protocol) || returnUrl.username || returnUrl.password) throw new Error("Invalid application URL.");
  } catch {
    return Response.json({ error: "Payment service is not configured." }, { status: 503 });
  }

  const orderCode = createTestOrderCode();
  try {
    const payment = await payosClient().paymentRequests.create({
      orderCode,
      amount: TEST_PAYMENT_AMOUNT,
      description: "Cardora test",
      cancelUrl: returnUrl.toString(),
      returnUrl: returnUrl.toString(),
    });
    if (payment.orderCode !== orderCode || payment.amount !== TEST_PAYMENT_AMOUNT || !payment.paymentLinkId || !payment.checkoutUrl || !payment.qrCode) {
      return Response.json({ error: "payOS returned an invalid payment link. Check the payOS dashboard before creating another." }, { status: 502 });
    }
    return Response.json({
      paymentLinkId: payment.paymentLinkId,
      orderCode,
      checkoutUrl: payment.checkoutUrl,
      qrCode: payment.qrCode,
      amount: payment.amount,
      token: testPaymentToken(authorization.user.id, orderCode, checksumKey!),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not create the payment link. Check the payOS dashboard before trying again." }, { status: 502 });
  }
}
