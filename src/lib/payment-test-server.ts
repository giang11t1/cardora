import "server-only";
import { serverSupabase } from "@/lib/supabase/server";

export async function authorizePaymentTest(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return { error: Response.json({ error: "Not found." }, { status: 404 }) };
  }
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return { error: Response.json({ error: "Invalid request origin." }, { status: 403 }) };
  }
  const client = await serverSupabase();
  if (!client) return { error: Response.json({ error: "Account service is not configured." }, { status: 503 }) };
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return { error: Response.json({ error: "Please sign in." }, { status: 401 }) };
  return { user };
}
