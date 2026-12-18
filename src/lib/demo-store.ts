"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { wishesSchema } from "./wedding-wishes.ts";
export { rsvpSchema, type RsvpEntry } from "./wedding-rsvp.ts";
export { draftSchema, sectionSchema, type WeddingDraft } from "./wedding-draft-schema";

const storageUnavailable = "__HY_STORAGE_UNAVAILABLE__";
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("hy-studio-storage", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("hy-studio-storage", callback);
  };
}
function serverSnapshot() { return ""; }

export function useDemoStorage<T>(key: string, schema: z.ZodType<T>, initialValue: T) {
  const [writeError, setWriteError] = useState("");
  const getSnapshot = useCallback(() => {
    try { return window.localStorage.getItem(key) ?? ""; }
    catch { return storageUnavailable; }
  }, [key]);
  const raw = useSyncExternalStore(subscribe, getSnapshot, serverSnapshot);
  const result = useMemo(() => {
    if (!raw) return { value: initialValue, error: "" };
    if (raw === storageUnavailable) return { value: initialValue, error: "Trình duyệt không cho phép truy cập bộ nhớ. Hãy bật lưu trữ để sử dụng bản demo." };
    try {
      const parsed = schema.safeParse(JSON.parse(raw));
      if (parsed.success) return { value: parsed.data, error: "" };
      return { value: initialValue, error: "Dữ liệu demo đã lưu không hợp lệ. Hãy xóa bản lưu để bắt đầu lại." };
    } catch {
      return { value: initialValue, error: "Không đọc được dữ liệu demo. Hãy xóa bản lưu để bắt đầu lại." };
    }
  }, [raw, schema, initialValue]);
  const save = useCallback((value: T) => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) { setWriteError("Thông tin chưa hợp lệ. Vui lòng kiểm tra lại."); return false; }
    try {
      window.localStorage.setItem(key, JSON.stringify(parsed.data));
      window.dispatchEvent(new Event("hy-studio-storage"));
      setWriteError("");
      return true;
    } catch {
      setWriteError("Không lưu được bản demo. Bộ nhớ có thể đã đầy hoặc bị chặn.");
      return false;
    }
  }, [key, schema]);
  const reset = useCallback(() => {
    try {
      window.localStorage.removeItem(key);
      window.dispatchEvent(new Event("hy-studio-storage"));
      setWriteError("");
    } catch { setWriteError("Không xóa được bản lưu. Hãy kiểm tra quyền lưu trữ của trình duyệt."); }
  }, [key]);
  return { value: result.value, hasStoredValue: !!raw && raw !== storageUnavailable, error: writeError || result.error, readError: result.error, save, reset };
}

export const guestbookSchema = wishesSchema;
export type GuestbookEntry = z.infer<typeof guestbookSchema>[number];
