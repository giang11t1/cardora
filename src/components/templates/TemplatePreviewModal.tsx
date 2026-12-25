"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { currency, templates, getTemplatePackage, type TemplateInfo } from "@/lib/catalog";
import { previewCloseSchema, previewStateSchema, trustedPreviewMessage, type PreviewCommand, type PreviewState } from "@/lib/preview-message-types";
import { MobilePreviewFrame } from "./MobilePreviewFrame";
import { TemplatePreviewControls } from "./TemplatePreviewControls";
import { TemplatePreviewQRCode } from "./TemplatePreviewQRCode";
import { TemplatePreviewActions } from "./TemplatePreviewActions";
import { themeHref } from "@/lib/template-themes";
import { useVariantFrame } from "./template-theme";
import { T, useAppLocale } from "../i18n/LocaleProvider";

export function TemplatePreviewModal({ template, variant = "original", onClose, onSelect }: { template: TemplateInfo; variant?: string; onClose: () => void; onSelect?: (template: TemplateInfo) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const previousPadding = document.body.style.paddingRight;
    document.body.style.paddingRight = `${window.innerWidth - document.documentElement.clientWidth}px`;
    document.body.style.overflow = "hidden";
    if (element) element.dataset.previewRoute = window.location.pathname;
    element?.showModal();
    return () => {
      element?.close();
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPadding;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  const close = useCallback(() => {
    const element = dialog.current;
    element?.querySelector("iframe")?.contentWindow?.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "stop" }));
    element?.close();
    onClose();
  }, [onClose]);
  return <dialog ref={dialog} className="live-preview-modal" data-preview-slug={template.slug} aria-labelledby="live-preview-title" onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
  }}>
    <PreviewContent key={template.slug} template={template} variant={variant} close={close} onSelect={onSelect} />
  </dialog>;
}

function PreviewContent({ template, variant, close, onSelect }: { template: TemplateInfo; variant: string; close: () => void; onSelect?: (template: TemplateInfo) => void }) {
  const { t, locale } = useAppLocale();
  const iframe = useRef<HTMLIFrameElement>(null);
  const [session, setSession] = useState(() => crypto.randomUUID());
  const [origin] = useState(() => typeof window === "undefined" ? "" : window.location.origin);
  const [state, setState] = useState<PreviewState | null>(null);
  const [failed, setFailed] = useState(false);
  const info = useRef<HTMLDetailsElement>(null);
  const code = `HY-${template.slug.toUpperCase()}`;
  const demoUrl = themeHref(`/demo/${template.slug}`, variant);
  useVariantFrame(iframe, template.slug, variant, session);
  useEffect(() => { if (info.current) info.current.open = window.matchMedia("(min-width: 700px)").matches; }, []);
  const send = useCallback((command: PreviewCommand["command"]) => {
    if (session) iframe.current?.contentWindow?.postMessage({ channel: "hy-preview/v1", type: "command", session, slug: template.slug, command } satisfies PreviewCommand, window.location.origin);
  }, [session, template.slug]);
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => setFailed(true), 15000);
    const receive = (event: MessageEvent) => {
      if (!trustedPreviewMessage(event, window.location.origin, iframe.current?.contentWindow ?? null)) return;
      const closing = previewCloseSchema.safeParse(event.data);
      if (closing.success && closing.data.slug === template.slug && closing.data.session === session) { close(); return; }
      const result = previewStateSchema.safeParse(event.data);
      if (!result.success || result.data.slug !== template.slug || result.data.session !== session) return;
      window.clearTimeout(timer);
      setFailed(false);
      setState(result.data);
    };
    window.addEventListener("message", receive);
    const frame = iframe.current;
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("message", receive);
      frame?.contentWindow?.postMessage({ channel: "hy-preview/v1", type: "command", session, slug: template.slug, command: "stop" } satisfies PreviewCommand, window.location.origin);
    };
  }, [session, template.slug, close]);
  const retry = () => { setState(null); setFailed(false); setSession(crypto.randomUUID()); };
  return <div className="live-preview-layout">
    <header className="live-preview-header"><div><h2 id="live-preview-title"><T text="Xem trước mẫu thiệp" /></h2><span>{code}</span></div><button autoFocus className="icon-button" aria-label={t("Đóng bản xem trước")} onClick={close}><X size={21} /></button></header>
    <div className="live-preview-body"><section className="live-preview-stage" aria-label={t("Lời mời trực tiếp")}>
      {session ? <MobilePreviewFrame key={session} iframe={iframe} src={`/demo/${template.slug}?embed=true&quickPreview=true&previewSession=${session}`} name={template.name} loading={!state} failed={failed} retry={retry} onLoad={() => send("ping")} onError={() => setFailed(true)} demoUrl={demoUrl} /> : <div className="live-phone-frame" role="status"><T text="Đang chuẩn bị bản xem trước…" /></div>}
      <TemplatePreviewControls state={state} send={send} demoUrl={demoUrl} />
      <p className="live-preview-note"><T text={state?.reducedMotion ? "Giảm chuyển động đang bật. Bạn vẫn có thể cuộn thủ công." : "Cuộn trong thiệp để khám phá. Chạm vào thiệp sẽ dừng tự cuộn."} /></p>
    </section><details ref={info} className="live-template-info" open><summary>{t("Thông tin mẫu")} {template.name}</summary><div>
      <span className="live-template-category">{t(template.category)}</span><h3>{template.name}</h3><p>{t(template.description)}</p>
      <dl><div><dt><T text="Mã mẫu" /></dt><dd>{code}</dd></div><div><dt><T text="Gói dự kiến" /></dt><dd>{getTemplatePackage(template.slug).name} · {currency(template.price, locale)}</dd></div></dl>
      <p className="live-preview-analytics"><T text="Chưa có thống kê lượt thích, lượt xem hoặc lượt sử dụng. Mẫu đang trong giai đoạn demo." /></p>
      <ul>{["Chỉnh sửa trực quan, không cần kinh nghiệm thiết kế.", "Gửi link cho khách qua Zalo, Messenger hoặc mạng xã hội.", "Hiển thị đẹp trên điện thoại lẫn máy tính."].map((benefit) => <li key={benefit}><Check size={17} /><span>{t(benefit)}</span></li>)}</ul>
      <p className="live-preview-note"><T text="Các tính năng chia sẻ website cá nhân cần dịch vụ xuất bản trong tương lai. Hiện tại bạn có thể chia sẻ link demo." /></p>
      {origin && <TemplatePreviewQRCode slug={template.slug} origin={origin} />}
    </div></details></div>
    <TemplatePreviewActions template={template} variant={variant} close={close} />
  </div>;
}
