import { browserSupabase } from "./supabase/browser";
import { safeAuthRedirect } from "./supabase/redirect";

export async function publishSession(): Promise<"user" | "guest" | "error"> {
  const client = browserSupabase();
  if (!client) return "guest";
  try {
    const { data, error } = await client.auth.getUser();
    if (data.user) return "user";
    if (!error || error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403 || error.code === "refresh_token_not_found" || error.code === "refresh_token_already_used" || error.code === "session_not_found") return "guest";
    return "error";
  } catch {
    return "error";
  }
}

export function publishReturnUrl(value: string): string {
  const safe = safeAuthRedirect(value);
  const url = new URL(safe, "https://cardora.invalid");
  if (!/^\/editor\/(?:cloud\/)?[a-zA-Z0-9-]+$/.test(url.pathname)) return "/thiep-cua-toi";
  url.searchParams.set("publish", "1");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function publishLoginUrl(editor: string): string {
  return `/dang-nhap?${new URLSearchParams({ next: publishReturnUrl(editor) })}`;
}
