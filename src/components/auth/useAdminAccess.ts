"use client";

import { useEffect, useState } from "react";

export function useAdminAccess(userId: string | null) {
  const [verifiedId, setVerifiedId] = useState<string | null>(null);
  useEffect(() => {
    setVerifiedId(null);
    if (!userId) return;
    const controller = new AbortController();
    fetch("/api/admin/session", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) return;
        if (!response.ok) throw new Error("Admin authorization request failed");
        const data: unknown = await response.json();
        if (typeof data !== "object" || data === null || !("authorized" in data) || data.authorized !== true) throw new Error("Invalid admin authorization response");
        if (!controller.signal.aborted) setVerifiedId(userId);
      })
      .catch((error: unknown) => { if (!controller.signal.aborted) console.error("[admin menu] authorization unavailable", error); });
    return () => controller.abort();
  }, [userId]);
  return !!userId && verifiedId === userId;
}
