import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseConfig } from "./config";

export async function serverSupabase(writable = false) {
  const config = supabaseConfig();
  if (!config) return null;
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      ...(writable ? { setAll: (items: { name: string; value: string; options: CookieOptions }[]) => {
        items.forEach(({ name, value, options }) => store.set(name, value, options));
      } } : {}),
    },
  });
}
