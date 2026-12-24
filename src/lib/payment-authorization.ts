import "server-only";
import { serverSupabase } from "@/lib/supabase/server";

export async function authorizePaymentOrderAccess(orderId: string, ownerId: string) {
  const client = await serverSupabase();
  if (!client) return Response.json({ error: "Account service is unavailable." }, { status: 503 });
  const result = await client.from("payment_orders").select("id").eq("id", orderId).eq("user_id", ownerId).maybeSingle();
  if (result.error) {
    console.error("[payment access] order access failed", result.error.code);
    return Response.json({ error: "Could not verify payment access." }, { status: 503 });
  }
  return result.data ? null : Response.json({ error: "Payment order not found or access restricted." }, { status: 404 });
}

export async function authorizePayment(request: Request) {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  if (!origin || origin !== `${url.protocol}//${request.headers.get("host") ?? url.host}`) {
    return { error: Response.json({ error: "Invalid request origin." }, { status: 403 }) };
  }
  const client = await serverSupabase();
  if (!client) return { error: Response.json({ error: "Account service is not configured." }, { status: 503 }) };
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return { error: Response.json({ error: "Please sign in." }, { status: 401 }) };
  return { user };
}
