"use client";

import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Eye, EyeOff, Heart, MessageCircleHeart, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { demoWishes, type LiveWishesSettings } from "@/lib/wedding-wishes";
import type { GuestbookEntry } from "@/lib/demo-store";
import { useWeddingGuestbook } from "./WeddingGuestbookProvider";
import { useInvitationActive } from "./use-invitation-active";
import { WeddingReactionLayer } from "./WeddingReactionLayer";
import { useInvitationLocale, T } from "@/components/i18n/LocaleProvider";

interface VisibleWish { entry: GuestbookEntry; expires: number }

function useControlCollision(container: RefObject<HTMLElement | null>, enabled: boolean) {
  const [overlap, setOverlap] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const root = container.current;
    const main = document.querySelector("main#main-content");
    const controls = root?.querySelector(".wish-controls");
    if (!root || !main || !controls) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const box = controls.getBoundingClientRect();
      const collision = box.width > 0 && box.height > 0 && Array.from(main.querySelectorAll("a[href], button, input, textarea, select, [role=button]")).some((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top
          && getComputedStyle(element).visibility !== "hidden";
      });
      setOverlap(collision);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check); };
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    resize.observe(main);
    const mutations = new MutationObserver(schedule);
    mutations.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open", "aria-expanded"] });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [container, enabled]);
  return overlap;
}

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
  const { entries, latest } = useWeddingGuestbook();
  const container = useRef<HTMLElement>(null);
  const controlsOverlap = useControlCollision(container, !demo && !editor);
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [feed, setFeed] = useState<VisibleWish[]>(() => (demo ? demoWishes.slice(0, Math.min(3, settings.maxVisible)) : []).map((entry) => ({
    entry, expires: Date.now() + settings.displayDuration * 1000,
  })));
  const sampleIndex = useRef(3);
  const seen = useRef<string | null>(null);
  const queue = useRef<string[]>([]);
  const known = useRef(new Set<string>());
  const publishedFeed = useRef<VisibleWish[]>([]);
  const nextAt = useRef(0);
  const pausedAt = useRef<number | null>(null);
  const reduced = useReducedMotion();
  const insert = useEffectEvent((entry: GuestbookEntry) => {
    setFeed((previous) => [...previous.filter((item) => item.entry.id !== entry.id), {
      entry, expires: Date.now() + settings.displayDuration * 1000,
    }].slice(-settings.maxVisible));
  });
  useEffect(() => {
    if (!demo || editor || !latest || latest.id === seen.current) return;
    seen.current = latest.id;
    insert(latest);
  }, [latest, editor, demo]);
  useEffect(() => {
    if (!demo || hidden || expanded || suppressed || !active) return;
    const timer = window.setInterval(() => {
      insert(demoWishes[sampleIndex.current++ % demoWishes.length]);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [hidden, expanded, suppressed, active, demo]);
  useEffect(() => {
    if (!demo || !feed.length) return;
    const timer = window.setTimeout(() => setFeed((previous) => previous.filter((item) => item.expires > Date.now())),
      Math.max(0, Math.min(...feed.map((item) => item.expires)) - Date.now()) + 10);
    return () => window.clearTimeout(timer);
  }, [feed, demo]);
  const updateQueue = useEffectEvent(() => {
    const ids = new Set(entries.map((entry) => entry.id));
    queue.current = queue.current.filter((id) => ids.has(id));
    const added = entries.filter((entry) => !known.current.has(entry.id)).map((entry) => entry.id);
    queue.current = [...added, ...queue.current];
    known.current = ids;
  });
  useEffect(() => {
    if (!demo) updateQueue();
  }, [entries, demo]);
  const tick = useEffectEvent(() => {
    const now = Date.now();
    const available = new Map(entries.map((entry) => [entry.id, entry]));
    let visible = publishedFeed.current.filter((item) => item.expires > now && available.has(item.entry.id));
    if (now >= nextAt.current && available.size) {
      if (!queue.current.length) queue.current = [...available.keys()];
      const count = queue.current.length;
      for (let index = 0; index < count; index++) {
        const id = queue.current.shift()!;
        const entry = available.get(id);
        if (!entry) continue;
        if (visible.some((item) => item.entry.id === id)) { queue.current.push(id); continue; }
        visible = [...visible, { entry, expires: now + settings.displayDuration * 1000 }].slice(-settings.maxVisible);
        nextAt.current = now + Math.max(1000, settings.displayDuration * 1000 / settings.maxVisible);
        break;
      }
    }
    if (visible.length !== publishedFeed.current.length || visible.some((item, index) => item !== publishedFeed.current[index])) {
      publishedFeed.current = visible;
      setFeed(visible);
    }
  });
  useEffect(() => {
    if (demo) return;
    if (!active || hidden || expanded || entries.length === 0) {
      pausedAt.current ??= Date.now();
      return;
    }
    if (pausedAt.current !== null) {
      const elapsed = Date.now() - pausedAt.current;
      publishedFeed.current = publishedFeed.current.map((item) => ({ ...item, expires: item.expires + elapsed }));
      nextAt.current += elapsed;
      pausedAt.current = null;
    }
    const initial = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 500);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, [active, hidden, expanded, demo, entries.length]);
  const background = `${settings.backgroundColor}${Math.round(settings.backgroundOpacity * 255).toString(16).padStart(2, "0")}`;
  const style = { "--wish-background": background, "--wish-text": settings.textColor } as CSSProperties;
  return <aside ref={container} className="floating-wishes" aria-label={t("Lời chúc trực tiếp")} data-live-active="true" data-published={!demo || undefined} data-forms-visible={suppressed || undefined} data-controls-overlap={controlsOverlap || undefined} style={style} hidden={(!demo && !entries.length) || (demo && suppressed) || !active}>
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
