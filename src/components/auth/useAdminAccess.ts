"use client";

import { useEffect, useState } from "react";

let pending: { userId: string; promise: Promise<boolean> } | null = null;
function checkAdmin(userId: string) {
  if (pending?.userId === userId) return pending.promise;
  const promise = fetch("/api/admin/session", { cache: "no-store" }).then(async (response) => {
    if (response.status === 401 || response.status === 403) return false;
    if (!response.ok) throw new Error("Admin authorization request failed");
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || !("authorized" in data) || data.authorized !== true) throw new Error("Invalid admin authorization response");
    return true;
  });
  pending = { userId, promise };
  const clear = () => { if (pending?.promise === promise) pending = null; };
  void promise.then(clear, clear);
  return promise;
}

export function useAdminAccess(userId: string | null) {
  const [verifiedId, setVerifiedId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) setVerifiedId(null); });
    if (!userId) {
      pending = null;
      return () => { active = false; };
    }
    void checkAdmin(userId).then((authorized) => {
      if (active && authorized) setVerifiedId(userId);
    }).catch((error: unknown) => { if (active) console.error("[admin menu] authorization unavailable", error); });
    return () => { active = false; };
  }, [userId]);
  return !!userId && verifiedId === userId;
}
