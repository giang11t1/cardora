"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TemplateInfo } from "@/lib/catalog";
import { previewStateSchema, trustedPreviewMessage, type PreviewCommand, type PreviewState } from "@/lib/preview-message-types";
import { demoUrl } from "@/lib/demo-navigation";
import { useDetailVariant, useVariantFrame } from "./template-theme";
import { themeHref } from "@/lib/template-themes";
import { TemplatePreviewControls } from "./TemplatePreviewControls";
import { TemplateEntitlementLabel } from "../PlanEntitlementLabel";
import { T, useAppLocale } from "../i18n/LocaleProvider";

const subscribe = () => () => {};
export function DetailLivePreview({ template }: { template: TemplateInfo }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  return ready ? <LivePreview key={template.slug} template={template} /> : <div className="detail-live-preview detail-live-placeholder" role="status"><T text="Đang mở lời mời…" /></div>;
}

function LivePreview({ template }: { template: TemplateInfo }) {
  const { t } = useAppLocale();
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const inView = useRef(false);
  const [session, setSession] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<PreviewState | null>(null);
  const [failed, setFailed] = useState(false);
  const variant = useDetailVariant();
  useVariantFrame(frame, template.slug, variant, session);
  const send = useCallback((command: PreviewCommand["command"]) => {
    if (session) frame.current?.contentWindow?.postMessage({ channel: "hy-preview/v1", type: "command", session, slug: template.slug, command } satisfies PreviewCommand, window.location.origin);
  }, [session, template.slug]);
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => setFailed(true), 15000);
    let synchronized = false;
    const receive = (event: MessageEvent) => {
      if (!trustedPreviewMessage(event, window.location.origin, frame.current?.contentWindow ?? null)) return;
      const result = previewStateSchema.safeParse(event.data);
      if (!result.success || result.data.slug !== template.slug || result.data.session !== session) return;
      window.clearTimeout(timer);
      setFailed(false);
      setState(result.data);
      if (!synchronized) {
        synchronized = true;
        send(inView.current ? "visible" : "hidden");
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView.current = entry.isIntersecting;
      send(entry.isIntersecting ? "visible" : "hidden");
    }, { threshold: 0.1 });
    if (stage.current) observer.observe(stage.current);
    window.addEventListener("message", receive);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("message", receive);
      send("stop");
    };
  }, [session, send, template.slug]);
  const loaded = () => { send("ping"); send(inView.current ? "visible" : "hidden"); };
  return <div className="detail-live-preview" ref={stage} aria-label={`${t("Xem trước trực tiếp")} ${template.name}`}>
    {session && <iframe ref={frame} src={`/demo/${template.slug}?embed=true&previewSession=${session}&cinematic=true`} title={`${t("Thiệp trực tiếp")} ${template.name}`} allow="autoplay" onLoad={loaded} onError={() => setFailed(true)} />}
    <TemplateEntitlementLabel id={template.slug} overlay />
    <TemplatePreviewControls state={state} send={send} demoUrl={themeHref(demoUrl(template.slug, { readOnly: true }), variant)} />
    {!state && !failed && <div className="detail-live-status" role="status"><T text="Đang mở lời mời…" /></div>}
    {failed && <div className="detail-live-status" role="alert"><T text="Chưa mở được lời mời." /> <button onClick={() => { setState(null); setFailed(false); setSession(crypto.randomUUID()); }}><T text="Thử lại" /></button> <a href={themeHref(demoUrl(template.slug, { readOnly: true, returnTo: themeHref(`/templates/${template.slug}`, variant) }), variant)}><T text="Mở demo" /></a></div>}
  </div>;
}
