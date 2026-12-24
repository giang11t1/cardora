import "server-only";
import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminSupabase } from "@/lib/supabase/admin";
import { configuredSiteOrigin } from "@/lib/site-metadata";

export const referralCookie = "cardora_referral";
const uuid = z.string().uuid();
const visitSchema = z.object({ token: uuid, expiresAt: z.string().datetime({ offset: true }) });
export function configuredPublicBaseUrl(): URL {
  const url = new URL(configuredSiteOrigin());
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
    || (process.env.NODE_ENV === "production" && url.protocol !== "https:")) throw new Error("Public application URL is not configured.");
  return url;
}

export async function trackPartnerReferral(request: NextRequest, response: NextResponse, session: SupabaseClient): Promise<NextResponse> {
  const code = request.nextUrl.pathname === "/" ? request.nextUrl.searchParams.get("ref") : null;
  const existing = uuid.safeParse(request.cookies.get(referralCookie)?.value);
  if (!code && !existing.success) return response;
  const admin = adminSupabase();
  if (!admin) {
    console.error("[partner referral] trusted service unavailable");
    if (/^\/api\/payments\/(prepare|create)$/.test(request.nextUrl.pathname))
      return NextResponse.json({ error: "Referral verification is unavailable. Retry the same checkout." }, { status: 503 });
    return response;
  }
  const { data: { user }, error: authError } = await session.auth.getUser();
  if (authError && existing.success) {
    console.error("[partner referral] identity verification unavailable", authError.code);
    if (/^\/api\/payments\/(prepare|create)$/.test(request.nextUrl.pathname))
      return NextResponse.json({ error: "Sign in again before checkout." }, { status: 401 });
  }
  let token = existing.success ? existing.data : null;
  if (code && /^[A-Z0-9]{2,64}$/.test(code)) {
    const { data, error } = await admin.rpc("issue_partner_referral", { p_code: code, p_existing: token, p_user: user?.id ?? null });
    if (error) {
      console.error("[partner referral] capture failed", error.code);
      return NextResponse.json({ error: "Could not verify referral. Reload this link." }, { status: 503 });
    }
    if (data !== null) {
      const visit = visitSchema.safeParse(data);
      if (!visit.success) {
        console.error("[partner referral] invalid server-issued visit");
        return NextResponse.json({ error: "Could not verify referral. Reload this link." }, { status: 503 });
      }
      token = visit.data.token;
      response.cookies.set(referralCookie, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
        path: "/", expires: new Date(visit.data.expiresAt) });
      response.headers.set("Cache-Control", "private, no-store");
    }
  }
  if (token && user) {
    const { data, error } = await admin.rpc("bind_partner_referral", { p_token: token, p_user: user.id });
    if (error || typeof data !== "boolean") {
      console.error("[partner referral] binding failed", error?.code);
      if (/^\/api\/payments\/(prepare|create)$/.test(request.nextUrl.pathname))
        return NextResponse.json({ error: "Could not preserve referral. Retry the same checkout." }, { status: 503 });
    } else if (!data) response.cookies.delete(referralCookie);
  }
  return response;
}
