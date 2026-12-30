"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import type { TemplateInfo } from "@/lib/catalog";
import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { TemplateCard } from "@/components/template-card";
import "./home-template-carousel.css";

const desktop = "(min-width: 1024px)";
const tablet = "(min-width: 640px)";
const mobile = "(min-width: 375px)";
const reduced = "(prefers-reduced-motion: reduce)";
const subscribe = (notify: () => void) => {
  const queries = [desktop, tablet, mobile, reduced].map((query) => window.matchMedia(query));
  queries.forEach((query) => query.addEventListener("change", notify));
  return () => queries.forEach((query) => query.removeEventListener("change", notify));
};
const snapshot = () => `${window.matchMedia(desktop).matches ? 4 : window.matchMedia(tablet).matches ? 3 : window.matchMedia(mobile).matches ? 1.5 : 1.2}:${window.matchMedia(reduced).matches}`;
const serverSnapshot = () => "4:false";

export function HomeTemplateCarousel({ templates, previewEnabled, category }: { templates: TemplateInfo[]; previewEnabled: boolean; category: string }) {
  const media = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [variants, setVariants] = useState<Record<string, string>>({});
  const [count, reducedMotion] = media.split(":");
  return <div className="home-template-carousel">
    <CarouselRow key={`${category}:${templates.map((template) => template.slug).join(",")}:${media}`}
      templates={templates} perView={Number(count)} reducedMotion={reducedMotion === "true"} previewEnabled={previewEnabled}
      variants={variants} onVariant={(slug, variant) => setVariants((current) => ({ ...current, [slug]: variant }))} />
    <div className="home-carousel-all"><Link href="/templates" className="button button-outline"><T text="Khám phá tất cả mẫu thiệp" /><ArrowUpRight size={18} aria-hidden="true" /></Link></div>
  </div>;
}

function CarouselRow({ templates, perView, reducedMotion, previewEnabled, variants, onVariant }: {
  templates: TemplateInfo[]; perView: number; reducedMotion: boolean; previewEnabled: boolean;
  variants: Record<string, string>; onVariant: (slug: string, variant: string) => void;
}) {
  const { t } = useAppLocale();
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const step = useRef(0);
  const interactionPaused = useRef(false);
  const destination = useRef<{ from: number; to: number; elapsed: number } | null>(null);
  const visibleRange = useRef([0, perView]);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const [position, setPosition] = useState(0);
  const [atEnd, setAtEnd] = useState(false);
  const [range, setRange] = useState([0, perView]);
  const [moving, setMoving] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [paused, setPaused] = useState(false);
  const canScroll = templates.length > perView;
  const loop = canScroll && !reducedMotion;
  const cloneCount = Math.ceil(perView);
  const padding = loop ? cloneCount : 0;
  const last = Math.max(0, templates.length - perView);
  const active = !loop && atEnd && last > 0 ? Math.ceil(last) : templates.length ? (position + templates.length) % templates.length : 0;
  const indicators = loop ? templates.length : Math.ceil(last) + 1;
  const entries = [
    ...(loop ? templates.slice(-cloneCount).map((template) => ({ template, key: `before:${template.slug}` })) : []),
    ...templates.map((template) => ({ template, key: template.slug })),
    ...(loop ? templates.slice(0, cloneCount).map((template) => ({ template, key: `after:${template.slug}` })) : []),
  ];
  const paint = (next: number) => {
    offset.current = loop ? ((next % templates.length) + templates.length) % templates.length : Math.max(0, Math.min(last, next));
    if (!loop) setAtEnd(offset.current >= last);
    const start = Math.floor(offset.current);
    const end = Math.ceil(offset.current + perView);
    track.current?.style.setProperty("transform", `translate3d(${-((offset.current + padding) * step.current)}px, 0, 0)`);
    track.current?.parentElement?.parentElement?.setAttribute("data-offset", String(offset.current));
    if (visibleRange.current[0] !== start || visibleRange.current[1] !== end) {
      setPosition(start);
      visibleRange.current = [start, end];
      setRange([start, end]);
    }
  };
  const goTo = (next: number) => {
    if (!canScroll || moving) return;
    const to = loop ? next : Math.max(0, Math.min(last, next));
    if (reducedMotion) { paint(to); return; }
    destination.current = { from: offset.current, to, elapsed: 0 };
    setMoving(true);
  };
  const move = (direction: number) => goTo(Math.floor(offset.current) + direction);
  const running = loop && !paused && !hovered && !focused && !touching && visible && pageVisible;
  const measure = useEffectEvent(() => {
    const slide = track.current?.querySelector<HTMLElement>(".home-carousel-slide");
    if (!slide || !track.current) return;
    step.current = slide.getBoundingClientRect().width + parseFloat(getComputedStyle(track.current).columnGap);
    paint(offset.current);
  });
  const frame = useEffectEvent((elapsed: number) => {
    if (interactionPaused.current || document.hidden) return;
    const target = destination.current;
    if (target) {
      target.elapsed = Math.min(600, target.elapsed + elapsed);
      const progress = target.elapsed / 600;
      paint(target.from + (target.to - target.from) * (1 - (1 - progress) ** 3));
      if (progress === 1) { destination.current = null; setMoving(false); }
    } else if (running && step.current > 0) {
      paint(offset.current + elapsed * 18 / 1000 / step.current);
    }
  });
  useEffect(() => {
    measure();
    const observer = new ResizeObserver(() => measure());
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting && entry.intersectionRatio >= .15), { threshold: [0, .15] });
    observer.observe(element);
    const visibility = () => setPageVisible(!document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  useEffect(() => {
    if ((!running && !moving) || !visible || !pageVisible) return;
    let previous = performance.now();
    let request: number;
    const tick = (now: number) => {
      frame(Math.max(0, Math.min(now - previous, 64)));
      previous = now;
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [running, moving, visible, pageVisible]);

  return <div className="home-carousel-row" role="region" aria-roledescription={t("Băng chuyền")} aria-label={t("Bộ sưu tập mẫu thiệp")}
    data-position={active} data-loop={loop} data-moving={moving} data-per-view={perView}
    data-autoplay={running}
    onFocusCapture={() => setFocused(true)}
    onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <div ref={viewport} className="home-carousel-viewport"
      onTouchStart={(event) => {
        interactionPaused.current = true;
        setTouching(true);
        dragged.current = false;
        touch.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
      }}
      onTouchMove={(event) => {
        if (touch.current && event.touches[0] && Math.abs(event.touches[0].clientX - touch.current.x) > 12) dragged.current = true;
      }}
      onTouchEnd={(event) => {
        const start = touch.current;
        const end = event.changedTouches[0];
        touch.current = null;
        interactionPaused.current = false;
        setTouching(false);
        if (start && end && Math.abs(end.clientX - start.x) > 40 && Math.abs(end.clientX - start.x) > Math.abs(end.clientY - start.y)) {
          move(end.clientX < start.x ? 1 : -1);
        }
      }}
      onTouchCancel={() => { touch.current = null; dragged.current = false; interactionPaused.current = false; setTouching(false); }}
      onClickCapture={(event) => { if (dragged.current) { event.preventDefault(); event.stopPropagation(); dragged.current = false; } }}>
      <div ref={track} className="home-carousel-track">
        {entries.map(({ template, key }, index) => {
          const shown = index >= range[0] + padding && index < range[1] + padding;
          return <div className="home-carousel-slide" key={key} inert={!shown} aria-hidden={!shown}
            onPointerEnter={(event) => { if (event.pointerType === "mouse") { interactionPaused.current = true; setHovered(true); } }}
            onPointerLeave={() => { interactionPaused.current = false; setHovered(false); }}
            role="group" aria-roledescription={t("Mẫu thiệp")} aria-label={`${t("Mẫu thiệp")} ${templates.indexOf(template) + 1} / ${templates.length}`}>
            <TemplateCard template={template} previewEnabled={previewEnabled} selectedVariant={variants[template.slug] ?? "original"}
              onVariantChange={(variant) => onVariant(template.slug, variant)} />
          </div>;
        })}
      </div>
    </div>
    <div className="home-carousel-controls">
      <button type="button" className="home-carousel-arrow" aria-label={t("Mẫu thiệp trước")} disabled={!canScroll || moving || !loop && position === 0} onClick={() => move(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
      <div className="home-carousel-indicators" role="group" aria-label={t("Vị trí bộ sưu tập")}>
        {Array.from({ length: indicators }, (_, index) => <button key={index} type="button" aria-label={`${t("Đến mẫu thiệp")} ${index + 1}`}
          aria-current={active === index ? "true" : undefined} disabled={moving || !canScroll}
          onClick={() => goTo(index)} />)}
      </div>
      <button type="button" className="home-carousel-arrow" aria-label={t("Mẫu thiệp tiếp theo")} disabled={!canScroll || moving || !loop && atEnd} onClick={() => move(1)}><ChevronRight size={19} aria-hidden="true" /></button>
      {loop && <button type="button" className="home-carousel-autoplay" aria-label={t(paused ? "Tiếp tục tự chuyển mẫu" : "Tạm dừng tự chuyển mẫu")}
        aria-pressed={paused} onClick={() => setPaused((current) => !current)}>{paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}</button>}
    </div>
  </div>;
}
