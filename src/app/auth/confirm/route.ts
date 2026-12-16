import { NextResponse, type NextRequest } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { safeAuthRedirect } from "@/lib/supabase/redirect";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  const client = await serverSupabase(true);
  if (client && token && (type === "email" || type === "recovery")) {
    const { error } = await client.auth.verifyOtp({ token_hash: token, type });
    if (!error) {
      const target = type === "recovery" ? "/dat-lai-mat-khau" : safeAuthRedirect(request.nextUrl.searchParams.get("next"));
      const response = new NextResponse(null, { status: 303, headers: { Location: target } });
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("Referrer-Policy", "no-referrer");
      return response;
    }
  }
  const response = new NextResponse(null, { status: 303, headers: { Location: "/dang-nhap?auth_error=link" } });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
