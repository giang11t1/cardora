import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { recoverPaymentFulfillments } from "@/lib/payment-fulfillment-recovery";
import { adminSupabase } from "@/lib/supabase/admin";
import { z } from "zod";
import { invalidatePartnerFinances } from "@/lib/partner-financial-cache";

const headers = { "Cache-Control": "no-store, private" };

export async function GET(request: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || !secret.trim()) {
    return Response.json({ error: "Recovery is unavailable." }, { status: 503, headers });
  }
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const supplied = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(supplied), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "Unauthorized." }, {
      status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer" },
    });
  }
  try {
    const { dispatched, completed, pending } = await recoverPaymentFulfillments();
    const admin = adminSupabase();
    if (!admin) throw new Error("Commission recovery is unavailable.");
    const result = await admin.rpc("reconcile_partner_commissions", { p_limit: 100 });
    const recovered = z.object({ credited: z.number().int().nonnegative(), failed: z.number().int().nonnegative() }).safeParse(result.data);
    if (recovered.success && recovered.data.credited > 0) invalidatePartnerFinances();
    if (result.error || !recovered.success || recovered.data.failed > 0) {
      console.error("[partner commissions] recovery requires attention", result.error?.code, recovered.success ? recovered.data.failed : "invalid result");
      throw new Error("Commission recovery requires attention.");
    }
    return Response.json({ dispatched, completed, pending, commissionsCredited: recovered.data.credited }, { headers });
  } catch {
    return Response.json({ error: "Recovery is temporarily unavailable." }, { status: 503, headers });
  }
}

export function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
}
