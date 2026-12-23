import { createHash } from "node:crypto";
import { z } from "zod";
import { authorizePayment, authorizePaymentOrderAccess } from "@/lib/payment-authorization";
import { adminSupabase } from "@/lib/supabase/admin";
import { PaymentStatusError, reconcilePaymentStatus } from "@/lib/payment-status";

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
    const admin = adminSupabase();
    if (!admin) throw new PaymentStatusError("unavailable");
    const key = createHash("sha256").update(`payment-status:${authorization.user.id}`).digest("hex");
    const { data, error } = await admin.rpc("consume_invitation_rsvp_rate_limit", { p_client_key: key });
    if (error || typeof data !== "boolean") throw new PaymentStatusError("unavailable");
    if (!data) return Response.json({ error: "Too many status requests. Try again later." }, { status: 429, headers: { ...headers, "Retry-After": "60" } });
    return Response.json(await reconcilePaymentStatus(parsed.data.orderId, authorization.user.id), { headers });
  } catch (error) {
    if (error instanceof PaymentStatusError && error.code === "not_found") return Response.json({ error: "Payment order not found." }, { status: 404, headers });
    if (error instanceof PaymentStatusError && error.code === "reconciliation") return Response.json({ error: "Payment requires reconciliation. Do not create another order." }, { status: 409, headers });
    return Response.json({ error: "Payment status is temporarily unavailable. Retry with the same order." }, { status: 503, headers });
  }
}
