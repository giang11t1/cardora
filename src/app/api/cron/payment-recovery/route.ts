import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { recoverPaymentFulfillments } from "@/lib/payment-fulfillment-recovery";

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
    return Response.json({ dispatched, completed, pending }, { headers });
  } catch {
    return Response.json({ error: "Recovery is temporarily unavailable." }, { status: 503, headers });
  }
}

export function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
}
