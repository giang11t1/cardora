"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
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

const POLL_INTERVAL_MS = 15_000;

export function WeddingGuestbookProvider({ initialEntries, publicationId, publicationSlug, published = false, allowSubmissions = true, editor = false, liveUpdates = false, children }: {
  initialEntries: GuestbookEntry[];
  publicationId?: string;
  publicationSlug?: string;
  published?: boolean;
  allowSubmissions?: boolean;
  editor?: boolean;
  liveUpdates?: boolean;
  children: React.ReactNode;
}) {
  const [submitted, setSubmitted] = useState<GuestbookEntry[]>([]);
  const [latest, setLatest] = useState<GuestbookEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const records = useRef<GuestbookEntry[]>([]);
  const lastSent = useRef(0);
  const request = useRef<AbortController | null>(null);
  const unavailable = useRef(false);
  const initialRequested = useRef(false);
  const writeSequence = useRef(0);
  const localWrites = useRef<{ entry: GuestbookEntry; sequence: number }[]>([]);
  const persistent = published || !!publicationId && !!publicationSlug;
  const refresh = useCallback(async () => {
    if (!persistent || !publicationId || !publicationSlug || request.current || unavailable.current || document.hidden) return;
    const controller = new AbortController();
    const startedAt = writeSequence.current;
    initialRequested.current = true;
    request.current = controller;
    try {
      const response = await fetch(`/api/publication-guestbook?${new URLSearchParams({ publicationId, slug: publicationSlug })}`, {
        cache: "no-store", signal: controller.signal,
      });
      const payload = await response.json();
      if (controller.signal.aborted) return;
      if (response.status === 404) {
        unavailable.current = true;
        records.current = [];
        setSubmitted([]);
        setLatest(null);
      }
      if (!response.ok) throw new Error(payload.error ?? "Không tải được lời chúc.");
      const parsed = z.object({ entries: z.array(publicEntrySchema) }).safeParse(payload);
      if (!parsed.success) throw new Error("Dữ liệu lời chúc không hợp lệ.");
      if (controller.signal.aborted) return;
      const entries = parsed.data.entries.map((entry) => ({ id: entry.id, name: entry.name, message: entry.message }));
      localWrites.current = localWrites.current.filter((item) => item.sequence > startedAt);
      const merged = [...new Map([...entries, ...localWrites.current.map((item) => item.entry)].map((entry) => [entry.id, entry])).values()];
      records.current = merged;
      setSubmitted(merged);
      setLatest((previous) => previous ?? entries[0] ?? null);
      setError("");
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được lời chúc.");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [persistent, publicationId, publicationSlug]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    const visibility = () => { if (!document.hidden && !initialRequested.current) void refresh(); };
    document.addEventListener("visibilitychange", visibility);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", visibility); request.current?.abort(); request.current = null; };
  }, [refresh]);
  useEffect(() => {
    if (!liveUpdates || !persistent || !publicationId || !publicationSlug) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const schedule = () => {
      clearTimeout(timer);
      if (!disposed && !document.hidden && !unavailable.current) timer = setTimeout(async () => {
        await refresh();
        schedule();
      }, POLL_INTERVAL_MS);
    };
    const visibility = () => {
      if (document.hidden && request.current) { const pendingRequest = request.current; request.current = null; pendingRequest.abort(); }
      if (!document.hidden) void refresh();
      schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", visibility);
    return () => { disposed = true; clearTimeout(timer); document.removeEventListener("visibilitychange", visibility); };
  }, [liveUpdates, persistent, publicationId, publicationSlug, refresh]);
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
      if (persistent) localWrites.current.push({ entry: accepted, sequence: ++writeSequence.current });
      records.current = [...new Map([...records.current, accepted].map((item) => [item.id, item])).values()];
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
    entries: [...new Map([...(persistent ? [] : initialEntries), ...submitted].map((entry) => [entry.id, entry])).values()],
    latest, busy, error, submit, reset, allowSubmissions: allowSubmissions && (!persistent || !!publicationId && !!publicationSlug), editor, persistent,
  }}>{children}</GuestbookContext.Provider>;
}

export function useWeddingGuestbook() {
  const context = useContext(GuestbookContext);
  if (!context) throw new Error("Wedding wishes require WeddingGuestbookProvider.");
  return context;
}
