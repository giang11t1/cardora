import { createHash } from "node:crypto";
import { z } from "zod";
import { payosClient } from "@/lib/payos";
import { findPaymentOrderByProviderCode, recordPaymentEvent } from "@/lib/payment-repository";
import { PaymentStatusError, reconcilePaymentStatus } from "@/lib/payment-status";

const webhookSchema = z.object({
  code: z.string(), desc: z.string(), success: z.boolean().optional(),
  signature: z.string().regex(/^[a-f0-9]{64}$/),
  data: z.object({
    orderCode: z.number().int().safe().positive(), amount: z.number().int().safe().positive(),
    description: z.string(), accountNumber: z.string(), reference: z.string().refine((value) => value.trim().length > 0),
    transactionDateTime: z.string(), currency: z.string(), paymentLinkId: z.string().min(1),
    code: z.string(), desc: z.string(),
    counterAccountBankId: z.string().nullable().optional(), counterAccountBankName: z.string().nullable().optional(),
    counterAccountName: z.string().nullable().optional(), counterAccountNumber: z.string().nullable().optional(),
    virtualAccountName: z.string().nullable().optional(), virtualAccountNumber: z.string().nullable().optional(),
  }).passthrough(),
});
const headers = { "Cache-Control": "no-store" };
const webhookFieldPaths = new Set([
  ...Object.keys(webhookSchema.shape),
  ...Object.keys(webhookSchema.shape.data.shape).map((field) => `data.${field}`),
]);

function successFieldInfo(payload: unknown) {
  if (payload === null || typeof payload !== "object" || !Object.hasOwn(payload, "success")) {
    return { present: false, type: "missing" };
  }
  const value = (payload as Record<string, unknown>).success;
  return { present: true, type: value === null ? "null" : Array.isArray(value) ? "array" : typeof value };
}

function isWebhookPayload(payload: unknown): payload is z.infer<typeof webhookSchema> {
  const result = webhookSchema.safeParse(payload);
  if (!result.success) {
    console.warn({
      stage: "schema_validation",
      code: "INVALID_WEBHOOK_SCHEMA",
      success: successFieldInfo(payload),
      issues: result.error.issues.slice(0, 20).map((issue) => {
        const path = issue.path.join(".");
        return { path: webhookFieldPaths.has(path) ? path : "$", code: issue.code };
      }),
    });
  }
  return result.success;
}

function verifyWebhook(provider: ReturnType<typeof payosClient>, payload: z.infer<typeof webhookSchema>) {
  // SDK 2.0.6 requires success in its type but verifies only the original data and signature.
  return provider.webhooks.verify(payload as Parameters<typeof provider.webhooks.verify>[0]);
}

export async function POST(request: Request) {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return Response.json({ error: "Expected JSON." }, { status: 415, headers });
    }
  let payload: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Missing body");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let raw = "", size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32768) {
        await reader.cancel();
        return Response.json({ error: "Request too large." }, { status: 413, headers });
      }
      raw += decoder.decode(value, { stream: true });
    }
    payload = JSON.parse(raw + decoder.decode());
  } catch {
    console.warn({ stage: "json_parsing", code: "INVALID_JSON" });
    return Response.json({ error: "Invalid request." }, { status: 400, headers });
  }
  if (!isWebhookPayload(payload)) return Response.json({ error: "Invalid request." }, { status: 400, headers });
  let provider: ReturnType<typeof payosClient>;
  try { provider = payosClient(); }
  catch { return Response.json({ error: "Service unavailable." }, { status: 503, headers }); }
  let data: Awaited<ReturnType<typeof provider.webhooks.verify>>;
  try { data = await verifyWebhook(provider, payload); }
  catch {
    console.warn({ stage: "signature_verification", code: "WEBHOOK_VERIFICATION_FAILED", success: successFieldInfo(payload) });
    return Response.json({ error: "Invalid webhook." }, { status: 400, headers });
  }

  if (data.orderCode === 123 && data.amount === 3000 && data.currency === "VND"
    && data.description === "VQRIO123" && data.reference === "TF230204212323"
    && data.paymentLinkId === "124c33293c43417ab7879e14c8d9eb18" && data.code === "00") {
    console.info({ stage: "confirmation_sample", code: "SIGNED_SAMPLE_RECOGNIZED", success: successFieldInfo(payload) });
    return Response.json({ received: true }, { headers });
  }
  try {
    const order = await findPaymentOrderByProviderCode(data.orderCode);
    if (!order) return Response.json({ error: "Payment order not found." }, { status: 404, headers });
    const digest = createHash("sha256").update(JSON.stringify([data.orderCode, data.reference, data.paymentLinkId, data.amount])).digest("hex");
    const eventKey = `payos:webhook:${digest}`;
    if (data.code !== "00" || data.currency !== "VND" || data.paymentLinkId !== order.provider_payment_link_id) {
      await recordPaymentEvent(order.id, `${eventKey}:reconciliation`, "payment.reconciliation");
      return Response.json({ received: true }, { headers });
    }
    try {
      const result = await reconcilePaymentStatus(order.id, order.user_id, {
        reference: data.reference, amount: data.amount, paymentLinkId: data.paymentLinkId,
      });
      if (result.status !== "paid" && result.status !== "partially_paid") {
        return Response.json({ error: "Payment status not yet confirmed." }, { status: 503, headers });
      }
      await recordPaymentEvent(order.id, `${eventKey}:received`, "payment.webhook");
      if (result.status === "paid" && result.fulfillmentStatus !== "completed") {
        return Response.json({ error: "Fulfillment is pending. Retry delivery." }, { status: 503, headers });
      }
    } catch (error) {
      if (!(error instanceof PaymentStatusError) || error.code !== "reconciliation") throw error;
      await recordPaymentEvent(order.id, `${eventKey}:reconciliation`, "payment.reconciliation");
    }
    return Response.json({ received: true }, { headers });
  } catch {
    return Response.json({ error: "Service unavailable." }, { status: 503, headers });
  }
}
