"use client";

import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import { Eye, EyeOff, Heart, MessageCircleHeart, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { demoWishes, type LiveWishesSettings } from "@/lib/wedding-wishes";
import type { GuestbookEntry } from "@/lib/demo-store";
import { useWeddingGuestbook } from "./WeddingGuestbookProvider";
import { useInvitationActive } from "./use-invitation-active";
import { WeddingReactionLayer } from "./WeddingReactionLayer";
import { useInvitationLocale, T } from "@/components/i18n/LocaleProvider";

interface VisibleWish { entry: GuestbookEntry; expires: number }

function WishComposer({ close }: { close: () => void }) {
  const { t } = useInvitationLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const { submit, busy, error, persistent } = useWeddingGuestbook();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="wish-compose" aria-labelledby="wish-compose-title" onClose={close}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <button className="wish-close" type="button" aria-label={t("Đóng hộp lời chúc")} onClick={close}><X size={18} /></button>
    <h3 id="wish-compose-title"><T text="Gửi lời chúc yêu thương" /></h3>
    {!persistent && <p><T text="Bản xem trước · Lời chúc chỉ có trong phiên này, không gửi đến cô dâu chú rể." /></p>}
    <form onSubmit={async (event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      if (await submit(String(fields.get("name") ?? ""), String(fields.get("message") ?? ""), String(fields.get("website") ?? ""))) close();
    }}>
      <label><T text="Tên trên lời chúc" /><input name="name" autoComplete="name" required maxLength={60} placeholder={t("Tên của bạn")} /></label>
      <label><T text="Lời chúc nổi" /><textarea name="message" required maxLength={500} rows={3} placeholder={t("Gửi hai bạn thật nhiều hạnh phúc…")} /></label>
      <label className="wish-honeypot" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <button className="button" type="submit" disabled={busy}>{t(busy ? "Đang gửi…" : "Gửi lời chúc")}</button>
    </form>
  </dialog>;
}

function ActiveWishes({ settings, editor, active, suppressed, demo }: { settings: LiveWishesSettings; editor: boolean; active: boolean; suppressed: boolean; demo: boolean }) {
  const { t } = useInvitationLocale();
  const { latest } = useWeddingGuestbook();
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [feed, setFeed] = useState<VisibleWish[]>(() => (demo ? demoWishes.slice(0, Math.min(3, settings.maxVisible)) : []).map((entry) => ({
    entry, expires: Date.now() + settings.displayDuration * 1000,
  })));
  const sampleIndex = useRef(3);
  const seen = useRef<string | null>(null);
  const reduced = useReducedMotion();
  const insert = useEffectEvent((entry: GuestbookEntry) => {
    setFeed((previous) => [...previous.filter((item) => item.entry.id !== entry.id), {
      entry, expires: Date.now() + settings.displayDuration * 1000,
    }].slice(-settings.maxVisible));
  });
  useEffect(() => {
    if (editor || !latest || latest.id === seen.current) return;
    seen.current = latest.id;
    insert(latest);
  }, [latest, editor]);
  useEffect(() => {
    if (!demo || hidden || expanded || suppressed || !active) return;
    const timer = window.setInterval(() => {
      insert(demoWishes[sampleIndex.current++ % demoWishes.length]);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [hidden, expanded, suppressed, active, demo]);
  useEffect(() => {
    if (!feed.length) return;
    const timer = window.setTimeout(() => setFeed((previous) => previous.filter((item) => item.expires > Date.now())),
      Math.max(0, Math.min(...feed.map((item) => item.expires)) - Date.now()) + 10);
    return () => window.clearTimeout(timer);
  }, [feed]);
  const background = `${settings.backgroundColor}${Math.round(settings.backgroundOpacity * 255).toString(16).padStart(2, "0")}`;
  const style = { "--wish-background": background, "--wish-text": settings.textColor } as CSSProperties;
  return <aside className="floating-wishes" aria-label={t("Lời chúc trực tiếp")} data-live-active="true" style={style} hidden={suppressed || !active}>
    {!hidden && <div className="live-wish-feed" role="log" aria-label={t("Lời chúc đang hiển thị")} aria-live="polite" aria-relevant="additions">
      <AnimatePresence initial={false}>
        {feed.slice(-settings.maxVisible).map(({ entry }, index, all) => <motion.div key={entry.id} className="floating-wish-bubble"
          layout={reduced ? false : "position"} initial={reduced ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: index === all.length - 1 ? 1 : 0.65 + index * 0.08, y: 0 }}
          exit={{ opacity: 0, ...(reduced ? {} : { y: -16 }), transition: { duration: reduced ? 0 : 0.5 } }}
          transition={{ duration: reduced ? 0 : settings.animationDuration }}>
          <strong>{entry.name}</strong><p>{demoWishes.includes(entry) ? t(entry.message) : entry.message}</p>
        </motion.div>)}
      </AnimatePresence>
    </div>}
    {!editor && <div className="wish-controls" role="group" aria-label={t("Tương tác lời chúc")}>
      {settings.allowSubmissions && <button type="button" className="wish-input-trigger" aria-label={t("Mở hộp lời chúc")} onClick={() => setExpanded(true)}><MessageCircleHeart size={17} /><span><T text="Gửi lời chúc..." /></span></button>}
      {settings.hearts && <button type="button" aria-label={t("Gửi trái tim")} onClick={() => window.dispatchEvent(new Event("hy-wish-sent"))}><Heart size={18} /></button>}
      <button type="button" aria-label={t(hidden ? "Hiện lời chúc" : "Ẩn lời chúc")} aria-pressed={!hidden} onClick={() => setHidden(!hidden)}>{hidden ? <EyeOff size={18} /> : <Eye size={18} />}</button>
    </div>}
    {!editor && settings.hearts && <WeddingReactionLayer />}
    {!editor && expanded && !suppressed && active && <WishComposer close={() => setExpanded(false)} />}
  </aside>;
}

export function FloatingGuestbook({ settings, rsvpVisible, editor = false, demo = true }: { settings: LiveWishesSettings; rsvpVisible: boolean; editor?: boolean; demo?: boolean }) {
  const active = useInvitationActive();
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (!editor) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { clearTimeout(timer); setPreview(false); };
    const start = () => {
      if (document.getElementById("rsvp") && rsvpVisible) return;
      clearTimeout(timer);
      setPreview(true);
      timer = setTimeout(stop, 8000);
    };
    window.addEventListener("hy-wishes-preview-start", start);
    window.addEventListener("hy-wishes-preview-stop", stop);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hy-wishes-preview-start", start);
      window.removeEventListener("hy-wishes-preview-stop", stop);
    };
  }, [editor, rsvpVisible]);
  useEffect(() => {
    if (editor && rsvpVisible) window.dispatchEvent(new Event("hy-wishes-preview-stop"));
  }, [editor, rsvpVisible]);
  return (!editor || preview) ? <ActiveWishes settings={settings} editor={editor} active={active} suppressed={rsvpVisible} demo={demo} /> : null;
}
