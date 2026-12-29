"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import { z } from "zod";
import { defaultReunionContent, reunionContentSchema, reunionDraftKey, reunionDraftSchema, type ReunionContent } from "@/lib/reunion-content";
import { defaultPresentation, type WeddingPresentation } from "@/lib/wedding-document";
import { resolveThemeVariant, themeVariables } from "@/lib/template-themes";
import { previewCommandSchema, trustedPreviewMessage } from "@/lib/preview-message-types";
import { ReunionOpening } from "./ReunionOpening";
import { ReunionInvitation } from "./ReunionInvitation";

export function ReunionExperience({ content, theme = defaultPresentation("the-reunion"), preview = false }: {
  content: ReunionContent; theme?: WeddingPresentation; preview?: boolean;
}) {
  const [opened, setOpened] = useState(preview);
  return <div style={themeVariables(resolveThemeVariant("the-reunion", theme.themeVariant).tokens) as CSSProperties}>
    {!opened && <ReunionOpening content={content} onOpen={() => setOpened(true)} />}
    {opened && <><ReunionInvitation content={content} /><footer className="reunion-section"><Link href="/">Cardora</Link></footer></>}
  </div>;
}

export function ReunionDemoRoute() {
  const hydrated = useSyncExternalStore(() => () => {}, () => true, () => false);
  return hydrated ? <LoadedReunionDemo /> : <main className="route-state" role="status">Đang mở thiệp họp lớp…</main>;
}

function LoadedReunionDemo() {
  const [initial] = useState(() => {
    const url = new URL(window.location.href);
    const preview = url.searchParams.get("embed") === "true" || url.searchParams.get("editorPreview") === "true";
    let content = defaultReunionContent(), themeVariant = url.searchParams.get("theme") ?? "original", error = "";
    try {
      const draft = url.searchParams.get("draft");
      if (draft) {
        const raw = localStorage.getItem(reunionDraftKey(draft));
        if (raw) {
          const record = reunionDraftSchema.parse(JSON.parse(raw));
          content = record.content; themeVariant = record.themeVariant;
        } else if (url.searchParams.get("editorPreview") !== "true") throw new Error("Missing reunion draft.");
      }
    } catch { error = "Không đọc được bản nháp họp lớp trên thiết bị."; }
    return { content, themeVariant, preview, error };
  });
  const [content, setContent] = useState(initial.content);
  const [theme, setTheme] = useState(() => ({ ...defaultPresentation("the-reunion"), themeVariant: initial.themeVariant }));
  const [error, setError] = useState(initial.error);
  useEffect(() => {
    const url = new URL(window.location.href), draft = url.searchParams.get("draft");
    const session = url.searchParams.get("previewSession");
    const state = () => {
      if (!session) return;
      window.parent.postMessage({
        channel: "hy-preview/v1", type: "state", session, slug: "the-reunion",
        playing: false, music: false, opened: true, musicAvailable: false,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      }, window.location.origin);
    };
    const receive = (event: MessageEvent) => {
      if (!trustedPreviewMessage(event, window.location.origin, window.parent)) return;
      if (event.data?.channel === "hy-theme/v1" && event.data.type === "select" && event.data.session === session && event.data.slug === "the-reunion") {
        const variant = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).safeParse(event.data.variant);
        if (variant.success) setTheme({ ...defaultPresentation("the-reunion"), themeVariant: variant.data });
        return;
      }
      if (url.searchParams.get("editorPreview") === "true" && event.data?.channel === "cardora:reunion-preview" && event.data.draft === draft) {
        const parsed = reunionContentSchema.safeParse(event.data.content);
        if (parsed.success) { setContent(parsed.data); setTheme({ ...defaultPresentation("the-reunion"), themeVariant: event.data.themeVariant }); setError(""); }
        return;
      }
      const parsed = previewCommandSchema.safeParse(event.data);
      if (!parsed.success || parsed.data.slug !== "the-reunion" || parsed.data.session !== session) return;
      state();
    };
    window.addEventListener("message", receive);
    if (url.searchParams.get("editorPreview") === "true") window.parent.postMessage({ channel: "cardora:reunion-preview-ready", draft }, window.location.origin);
    state();
    if (session) window.parent.postMessage({ channel: "hy-theme/v1", type: "ready", session, slug: "the-reunion", variant: "original" }, window.location.origin);
    return () => window.removeEventListener("message", receive);
  }, []);
  if (error) return <main className="route-state"><p role="alert">{error}</p></main>;
  return <ReunionExperience content={content} theme={theme} preview={initial.preview} />;
}
