import type { SupabaseClient, User } from "@supabase/supabase-js";

export type AdminAuthorization =
  | { status: "authorized"; user: User }
  | { status: "unauthenticated" | "forbidden" | "unavailable" };

export async function authorizeAdmin(client: SupabaseClient | null): Promise<AdminAuthorization> {
  if (!client) return { status: "unavailable" };
  try {
    const { data: { user }, error } = await client.auth.getUser();
    if (error) {
      if (error.status && error.status >= 500) {
        console.error("[admin authorization] authentication service unavailable");
        return { status: "unavailable" };
      }
      return { status: "unauthenticated" };
    }
    if (!user) return { status: "unauthenticated" };
    const result = await client.rpc("is_cardora_admin");
    if (result.error || typeof result.data !== "boolean") {
      console.error("[admin authorization] role lookup failed");
      return { status: "unavailable" };
    }
    return result.data ? { status: "authorized", user } : { status: "forbidden" };
  } catch {
    console.error("[admin authorization] authentication service unavailable");
    return { status: "unavailable" };
  }
}
