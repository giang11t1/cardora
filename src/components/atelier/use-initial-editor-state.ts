"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { draftSchema } from "@/lib/wedding-draft-schema";

const subscribe = () => () => {};
const serverSnapshot = () => "pending";

export function useInitialEditorState(id: string) {
  const [writeFailed, setWriteFailed] = useState(false);
  const cached = useRef<{ id: string; value: "fresh" | "existing" | "unavailable" } | null>(null);
  const snapshot = useCallback(() => {
    if (cached.current?.id === id) return cached.current.value;
    let value: "fresh" | "existing" | "unavailable";
    try {
      const savedDraft = localStorage.getItem(`hy:draft:${id}`);
      const hasRecord = localStorage.getItem(`hy:wedding-draft:${id}:v1`) !== null;
      const initializedFresh = localStorage.getItem(`hy:editor-initialized:${id}:v1`) === "fresh";
      let explicitFreshDraft = false;
      if (savedDraft && initializedFresh && !hasRecord) {
        try {
          const parsed = draftSchema.safeParse(JSON.parse(savedDraft));
          explicitFreshDraft = parsed.success && parsed.data.realGiftDefaults === true && typeof parsed.data.rsvpEnabled === "boolean";
        } catch { /* Invalid drafts are handled by the storage reader. */ }
      }
      value = initializedFresh && !hasRecord && (!savedDraft || explicitFreshDraft) ? "fresh" : [`hy:draft:${id}`, `hy:presentation:${id}:v1`, `hy:artwork:${id}:v1`,
        `hy:invitation-images:${id}:v1`, `hy:project-name:${id}:v1`]
        .some((key) => localStorage.getItem(key) !== null) ? "existing" : "fresh";
    } catch { value = "unavailable"; }
    cached.current = { id, value };
    return value;
  }, [id]);
  const result = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => {
    if (result !== "fresh") return;
    try {
      const key = `hy:editor-initialized:${id}:v1`;
      if (localStorage.getItem(key) === null) localStorage.setItem(key, "fresh");
    } catch {
      setWriteFailed(true);
    }
  }, [id, result]);
  return writeFailed ? "unavailable" : result;
}
