"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import { z } from "zod";
import { defaultReunionContent, reunionContentSchema, reunionDraftKey, reunionDraftSchema, type ReunionContent } from "@/lib/reunion-content";
import { defaultPresentation, weddingPresentationSchema, type WeddingPresentation } from "@/lib/wedding-document";
import { resolveThemeVariant, themeVariables } from "@/lib/template-themes";
import { trustedPreviewMessage } from "@/lib/preview-message-types";
import { defaultMusicSettings } from "@/lib/wedding-audio";
import { WeddingMusicPlayer } from "@/components/wedding/music/WeddingMusicPlayer";
import { DemoPlaybackController } from "@/components/wedding/DemoPlaybackController";
import { ReunionOpening } from "./ReunionOpening";
import { ReunionInvitation } from "./ReunionInvitation";

export function ReunionExperience({ content, theme = defaultPresentation("the-reunion"), preview = false, published = false, previewSession = null }: {
  content: ReunionContent; theme?: WeddingPresentation; preview?: boolean; published?: boolean; previewSession?: string | null;
}) {
  const [opened, setOpened] = useState(preview);
  return <div data-template="the-reunion" style={themeVariables(resolveThemeVariant("the-reunion", theme.themeVariant).tokens) as CSSProperties}>
    {opened && <DemoPlaybackController slug="the-reunion" session={previewSession} embed={!!previewSession}
      musicAvailable={theme.music.enabled && !!theme.music.trackId} suspendMusicOnCleanup={!published && preview} />}
    <WeddingMusicPlayer settings={theme.music} published={published} demo={!preview && !published} />
    {!opened && <ReunionOpening content={content} musicOnOpen={theme.music.start !== "manual"} onOpen={() => setOpened(true)} />}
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
    let content = defaultReunionContent(), theme = { ...defaultPresentation("the-reunion"), themeVariant: url.searchParams.get("theme") ?? "original" }, error = "";
    try {
      const draft = url.searchParams.get("draft");
      if (draft) {
        const raw = localStorage.getItem(reunionDraftKey(draft));
        if (raw) {
          const record = reunionDraftSchema.parse(JSON.parse(raw));
          content = record.content; theme = { ...theme, themeVariant: record.themeVariant, music: record.music ?? defaultMusicSettings };
        } else if (url.searchParams.get("editorPreview") !== "true") throw new Error("Missing reunion draft.");
      }
    } catch { error = "Không đọc được bản nháp họp lớp trên thiết bị."; }
    if (url.searchParams.get("editorPreview") === "true") theme = { ...theme, music: defaultMusicSettings };
    return { content, theme, preview, editorPreview: url.searchParams.get("editorPreview") === "true", previewSession: url.searchParams.get("previewSession"), error };
  });
  const [content, setContent] = useState(initial.content);
  const [theme, setTheme] = useState<WeddingPresentation>(initial.theme);
  const [error, setError] = useState(initial.error);
  useEffect(() => {
    const url = new URL(window.location.href), draft = url.searchParams.get("draft");
    const session = url.searchParams.get("previewSession");
    const receive = (event: MessageEvent) => {
      if (!trustedPreviewMessage(event, window.location.origin, window.parent)) return;
      if (event.data?.channel === "hy-theme/v1" && event.data.type === "select" && event.data.session === session && event.data.slug === "the-reunion") {
        const variant = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).safeParse(event.data.variant);
        if (variant.success) setTheme((current) => ({ ...current, themeVariant: variant.data }));
        return;
      }
      if (url.searchParams.get("editorPreview") === "true" && event.data?.channel === "cardora:reunion-preview" && event.data.draft === draft) {
        const parsed = reunionContentSchema.safeParse(event.data.content);
        const presentation = weddingPresentationSchema.safeParse(event.data.theme);
        if (parsed.success && presentation.success) { setContent(parsed.data); setTheme(presentation.data); setError(""); }
        return;
      }
    };
    window.addEventListener("message", receive);
    if (url.searchParams.get("editorPreview") === "true") window.parent.postMessage({ channel: "cardora:reunion-preview-ready", draft }, window.location.origin);
    if (url.searchParams.get("editorPreview") === "true") window.dispatchEvent(new Event("hy-editor-preview-hydrated"));
    if (session) window.parent.postMessage({ channel: "hy-theme/v1", type: "ready", session, slug: "the-reunion", variant: "original" }, window.location.origin);
    return () => window.removeEventListener("message", receive);
  }, []);
  if (error) return <main className="route-state"><p role="alert">{error}</p></main>;
  const experience = <ReunionExperience content={content} theme={theme} preview={initial.preview} previewSession={initial.previewSession} />;
  return initial.editorPreview ? <div data-reunion-editor-preview="true" data-editor-preview-hydrated="true">{experience}</div> : experience;
}
