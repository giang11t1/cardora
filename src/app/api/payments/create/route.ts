import { z } from "zod";
import { authorizePayment } from "@/lib/payment-authorization";
import { createPreparedCheckout, PaymentCheckoutError } from "@/lib/payment-checkout";

const schema = z.union([
  z.object({ preparationId: z.string().uuid() }).strict(),
  z.object({ operationId: z.string().uuid() }).strict(),
  z.object({ orderId: z.string().uuid() }).strict(),
]);
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const started = performance.now();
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400, headers });
  try {
    const checkoutId = "preparationId" in parsed.data ? parsed.data.preparationId
      : "operationId" in parsed.data ? parsed.data.operationId : parsed.data.orderId;
    const kind = "preparationId" in parsed.data ? "preparation" : "operationId" in parsed.data ? "publication" : "upgrade";
    const result = await createPreparedCheckout(checkoutId, authorization.user.id, kind);
    return Response.json(result, { headers: { ...headers, "Server-Timing": `checkout;dur=${(performance.now() - started).toFixed(1)}` } });
  } catch (error) {
    if (error instanceof PaymentCheckoutError) {
      if (error.code === "not_found") return Response.json({ error: "Preparation not found." }, { status: 404, headers });
      if (error.code === "conflict") return Response.json({ error: "Preparation or payment cannot be used." }, { status: 409, headers });
      if (error.code === "plan_upgrade_required" && error.details) {
        return Response.json({
          code: "PLAN_UPGRADE_REQUIRED",
          error: "The selected plan does not include all active invitation requirements.",
          ...error.details,
        }, { status: 422, headers });
      }
    }
    return Response.json({ error: "Payment is unavailable or requires reconciliation. Do not create another payment." }, { status: 503, headers });
  }
}
