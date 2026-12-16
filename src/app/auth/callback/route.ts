import { NextResponse, type NextRequest } from "next/server";
import { safeAuthRedirect } from "@/lib/supabase/redirect";
import { serverSupabase } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const target = safeAuthRedirect(params.get("next"));
  const code = params.get("code");
  let success = false;
  if (code && !params.has("error")) {
    const client = await serverSupabase(true);
    if (client) {
      try {
        const { error } = await client.auth.exchangeCodeForSession(code);
        success = !error;
      } catch {
        success = false;
      }
    }
  }
  const destination = success ? target : `/dang-nhap?${new URLSearchParams({ auth_error: "oauth", next: target })}`;
  const response = new NextResponse(null, { status: 303, headers: { Location: destination } });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
