"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { GuestbookEntry } from "@/lib/demo-store";
import { validateWishSubmission } from "@/lib/wedding-wishes";

interface GuestbookContextValue {
  entries: GuestbookEntry[];
  latest: GuestbookEntry | null;
  busy: boolean;
  error: string;
  allowSubmissions: boolean;
  editor: boolean;
  persistent: boolean;
  submit: (name: string, message: string, website?: string) => Promise<boolean>;
  reset: () => void;
}
const GuestbookContext = createContext<GuestbookContextValue | null>(null);

const publicEntrySchema = z.object({
  id: z.string().uuid(),
  name: z.string().max(150),
  message: z.string().max(2000),
});

export function WeddingGuestbookProvider({ initialEntries, publicationId, publicationSlug, published = false, allowSubmissions = true, editor = false, children }: {
  initialEntries: GuestbookEntry[];
  publicationId?: string;
  publicationSlug?: string;
  published?: boolean;
  allowSubmissions?: boolean;
  editor?: boolean;
  children: React.ReactNode;
}) {
  const [submitted, setSubmitted] = useState<GuestbookEntry[]>([]);
  const [latest, setLatest] = useState<GuestbookEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const records = useRef<GuestbookEntry[]>([]);
  const lastSent = useRef(0);
  const persistent = published || !!publicationId && !!publicationSlug;
  useEffect(() => {
    if (!persistent || !publicationId || !publicationSlug) return;
    let active = true;
    void fetch(`/api/publication-guestbook?${new URLSearchParams({ publicationId, slug: publicationSlug })}`, {
      cache: "no-store",
    }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Không tải được lời chúc.");
      const parsed = z.object({ entries: z.array(publicEntrySchema) }).safeParse(payload);
      if (!parsed.success) throw new Error("Dữ liệu lời chúc không hợp lệ.");
      if (!active) return;
      const entries = parsed.data.entries.map((entry) => ({ id: entry.id, name: entry.name, message: entry.message }));
      const merged = [...new Map([...entries, ...records.current].map((entry) => [entry.id, entry])).values()];
      records.current = merged;
      setSubmitted(merged);
      setLatest((previous) => previous ?? entries[0] ?? null);
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "Không tải được lời chúc.");
    });
    return () => { active = false; };
  }, [persistent, publicationId, publicationSlug]);
  const submit = async (name: string, message: string, website = "") => {
    if (!allowSubmissions || editor) { setError("Tính năng gửi lời chúc hiện không khả dụng."); return false; }
    if (persistent && (!publicationId || !publicationSlug)) { setError("Tính năng gửi lời chúc hiện không khả dụng."); return false; }
    if (pending.current) return false;
    const entry = { id: crypto.randomUUID(), name: name.trim(), message: message.trim() };
    const validation = website ? "Không thể gửi lời chúc. Hãy thử lại." : validateWishSubmission(entry, persistent ? 0 : records.current.length, lastSent.current);
    if (validation) { setError(validation); return false; }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      let accepted = entry;
      if (persistent && publicationId && publicationSlug) {
        const response = await fetch("/api/publication-guestbook", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ publicationId, slug: publicationSlug, name: entry.name, message: entry.message, website }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Không thể gửi lời chúc.");
        const result = z.object({ entry: publicEntrySchema }).safeParse(payload);
        if (!result.success) throw new Error("Dữ liệu lời chúc không hợp lệ.");
        accepted = result.data.entry;
      } else {
        await Promise.resolve();
      }
      records.current = [...records.current, accepted];
      setSubmitted(records.current);
      setLatest(accepted);
      lastSent.current = Date.now();
      window.dispatchEvent(new Event("hy-wish-sent"));
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể gửi lời chúc.");
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const reset = () => { if (persistent) return; records.current = []; setSubmitted([]); setLatest(null); setError(""); lastSent.current = 0; };
  return <GuestbookContext.Provider value={{
    entries: [...new Map([...initialEntries, ...submitted].map((entry) => [entry.id, entry])).values()],
    latest, busy, error, submit, reset, allowSubmissions: allowSubmissions && (!persistent || !!publicationId && !!publicationSlug), editor, persistent,
  }}>{children}</GuestbookContext.Provider>;
}

export function useWeddingGuestbook() {
  const context = useContext(GuestbookContext);
  if (!context) throw new Error("Wedding wishes require WeddingGuestbookProvider.");
  return context;
}
