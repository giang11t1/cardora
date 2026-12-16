"use client";

import { createContext, useContext, useRef, useState } from "react";
import type { GuestbookEntry } from "@/lib/demo-store";
import { validateWishSubmission } from "@/lib/wedding-wishes";

interface GuestbookContextValue {
  entries: GuestbookEntry[];
  latest: GuestbookEntry | null;
  busy: boolean;
  error: string;
  allowSubmissions: boolean;
  editor: boolean;
  submit: (name: string, message: string, website?: string) => Promise<boolean>;
  reset: () => void;
}
const GuestbookContext = createContext<GuestbookContextValue | null>(null);

/** All current invitation routes are demos; submissions live only in this renderer session. */
export function WeddingGuestbookProvider({ initialEntries, allowSubmissions = true, editor = false, children }: { initialEntries: GuestbookEntry[]; allowSubmissions?: boolean; editor?: boolean; children: React.ReactNode }) {
  const [submitted, setSubmitted] = useState<GuestbookEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const records = useRef<GuestbookEntry[]>([]);
  const lastSent = useRef(0);
  const submit = async (name: string, message: string, website = "") => {
    if (!allowSubmissions || editor) { setError("Tính năng gửi lời chúc hiện không khả dụng."); return false; }
    if (pending.current) return false;
    const entry = { id: crypto.randomUUID(), name: name.trim(), message: message.trim() };
    const validation = website ? "Không thể gửi lời chúc. Hãy thử lại." : validateWishSubmission(entry, records.current.length, lastSent.current);
    if (validation) { setError(validation); return false; }
    pending.current = true;
    setBusy(true);
    setError("");
    await Promise.resolve();
    records.current = [...records.current, entry];
    setSubmitted(records.current);
    lastSent.current = Date.now();
    pending.current = false;
    setBusy(false);
    window.dispatchEvent(new Event("hy-wish-sent"));
    return true;
  };
  const reset = () => { records.current = []; setSubmitted([]); setError(""); lastSent.current = 0; };
  return <GuestbookContext.Provider value={{
    entries: [...new Map([...initialEntries, ...submitted].map((entry) => [entry.id, entry])).values()],
    latest: submitted.at(-1) ?? null, busy, error, submit, reset, allowSubmissions, editor,
  }}>{children}</GuestbookContext.Provider>;
}

export function useWeddingGuestbook() {
  const context = useContext(GuestbookContext);
  if (!context) throw new Error("Wedding wishes require WeddingGuestbookProvider.");
  return context;
}
