"use client";

import type { User } from "@supabase/supabase-js";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseConfig } from "@/lib/supabase/config";

export type AccountState = { status: "loading" } | { status: "guest" } | { status: "error" } | { status: "user"; user: User };
const loading: AccountState = { status: "loading" };
let state: AccountState = supabaseConfig() ? loading : { status: "guest" };
let started = false;
let revision = 0;
const listeners = new Set<() => void>();
const setState = (next: AccountState) => { state = next; listeners.forEach((listener) => listener()); };

export function subscribeAccount(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    const client = browserSupabase();
    if (client) {
      client.auth.onAuthStateChange((event, session) => {
        if (event === "INITIAL_SESSION") return;
        revision++;
        setState(session ? { status: "user", user: session.user } : { status: "guest" });
      });
      const current = revision;
      void client.auth.getUser().then(({ data, error }) => {
        if (revision !== current) return;
        setState(data.user ? { status: "user", user: data.user } : { status: error && error.name !== "AuthSessionMissingError" ? "error" : "guest" });
      }).catch(() => { if (revision === current) setState({ status: "error" }); });
    }
  }
  return () => { listeners.delete(listener); };
}
export const accountSnapshot = () => state;
export const serverAccountSnapshot = () => loading;
