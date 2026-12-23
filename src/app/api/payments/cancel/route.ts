import { z } from "zod";
import { authorizePayment, authorizePaymentOrderAccess } from "@/lib/payment-authorization";
import { cancelPreparedPayment, PaymentCancellationError } from "@/lib/payment-cancellation";

const requestSchema = z.object({ orderId: z.string().uuid() }).strict();
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const authorization = await authorizePayment(request);
  if (authorization.error) {
    authorization.error.headers.set("Cache-Control", "no-store");
    return authorization.error;
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "Expected JSON." }, { status: 415, headers });
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 1024) return Response.json({ error: "Request too large." }, { status: 413, headers });
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400, headers });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400, headers });
  const denied = await authorizePaymentOrderAccess(parsed.data.orderId, authorization.user.id);
  if (denied) { denied.headers.set("Cache-Control", "no-store"); return denied; }
  try {
    return Response.json(await cancelPreparedPayment(parsed.data.orderId, authorization.user.id), { headers });
  } catch (error) {
    if (error instanceof PaymentCancellationError) {
      if (error.code === "not_found") return Response.json({ error: "Payment order not found." }, { status: 404, headers });
      if (error.code === "conflict") return Response.json({ error: "Payment was received or the order cannot be cancelled." }, { status: 409, headers });
    }
    return Response.json({ error: "Cancellation could not be confirmed. Reconcile this order before creating another." }, { status: 503, headers });
  }
}
