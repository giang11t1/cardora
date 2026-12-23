import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { musicLibrary } from "@/config/music-library";
import { trackPartnerReferral } from "@/lib/partner-referral";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (process.env.NODE_ENV === "production" && /^\/music\/demo\/.*\.mp3$/i.test(path)
    && !musicLibrary.some((track) => track.audioUrl === path && track.publication === "allowed")) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  if (path === "/_next/image") {
    const source = request.nextUrl.searchParams.get("url");
    if (source) {
      try {
        const url = new URL(source, request.url);
        if (url.origin === request.nextUrl.origin && url.pathname === "/api/public-invitation-asset") {
          return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
        }
      } catch {
        // The image optimizer will reject invalid URLs.
      }
    }
    return NextResponse.next();
  }
  const adminPage = path === "/admin" || path.startsWith("/admin/");
  const adminApi = path === "/api/admin" || path.startsWith("/api/admin/");
  if (request.nextUrl.pathname === "/api/payments/webhook" || request.nextUrl.pathname === "/api/cron/payment-recovery") return NextResponse.next({ request });
  const config = supabaseConfig();
  if (!config) return adminPage || adminApi ? new NextResponse("Dịch vụ xác thực không khả dụng.", { status: 503, headers: { "Cache-Control": "private, no-store" } }) : NextResponse.next({ request });
  let response = NextResponse.next({ request });
  const client = createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (items, headers) => {
        items.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        items.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });
  if (adminPage || adminApi) {
    const authorization = await authorizeAdmin(client);
    if (authorization.status !== "authorized") {
      const status = authorization.status === "unauthenticated" ? 401 : authorization.status === "forbidden" ? 403 : 503;
      if (adminPage && status === 401) {
        const url = new URL("/dang-nhap", request.url);
        url.searchParams.set("next", `${path}${request.nextUrl.search}`);
        const redirect = NextResponse.redirect(url);
        response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
        redirect.headers.set("Cache-Control", "private, no-store");
        return redirect;
      }
      return adminApi
        ? NextResponse.json({ error: status === 401 ? "Hãy đăng nhập." : status === 403 ? "Không có quyền truy cập." : "Dịch vụ xác thực không khả dụng." }, { status, headers: { "Cache-Control": "private, no-store" } })
        : new NextResponse(status === 403 ? "Bạn không có quyền truy cập trang quản trị." : "Dịch vụ xác thực không khả dụng.", { status, headers: { "Cache-Control": "private, no-store" } });
    }
    response.headers.set("Cache-Control", "private, no-store");
  } else {
    await client.auth.getClaims();
  }
  return adminPage || adminApi ? response : trackPartnerReferral(request, response, client);
}

export const config = {
  matcher: ["/music/demo/:path*", "/_next/image", "/admin/:path*", "/api/admin/:path*", "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp3|wav)$).*)"],
};
