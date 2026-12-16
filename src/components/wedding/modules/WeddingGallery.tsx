"use client";

import { InvitationText } from "../InvitationText";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Maximize, Pause, Play, X, ZoomIn, ZoomOut } from "lucide-react";
import type { GalleryImage, GallerySettings } from "@/lib/wedding-modules";
import { ModulePhoto } from "./ModulePhoto";
import { AnimatedElement } from "../animation/AnimatedElement";

export function WeddingGallery({ images, settings }: { images: GalleryImage[]; settings: GallerySettings }) {
  const [active, setActive] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [hidden, setHidden] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const image = active === null ? null : images[active];
  const isOpen = active !== null && images.length > 0;
  const move = (offset: number) => { setActive((current) => current === null ? null : (current + offset + images.length) % images.length); setZoom(1); };
  const open = (index: number) => { opener.current = window.document.activeElement instanceof HTMLElement ? window.document.activeElement : null; setActive(index); setZoom(1); setPlaying(false); };
  const close = () => { setActive(null); setPlaying(false); };
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    const visibility = () => setHidden(window.document.hidden);
    update(); visibility(); media.addEventListener("change", update); window.document.addEventListener("visibilitychange", visibility);
    return () => { media.removeEventListener("change", update); window.document.removeEventListener("visibilitychange", visibility); };
  }, []);
  useEffect(() => {
    if (!isOpen) return;
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    const previous = window.document.body.style.overflow;
    window.document.body.style.overflow = "hidden";
    return () => { element.close(); window.document.body.style.overflow = previous; opener.current?.focus(); };
  }, [isOpen]);
  useEffect(() => {
    if (!playing || reduced || hidden || !isOpen || images.length < 2) return;
    const timer = setInterval(() => { setActive((current) => current === null ? null : (current + 1) % images.length); setZoom(1); }, settings.interval * 1000);
    return () => clearInterval(timer);
  }, [playing, reduced, hidden, isOpen, images.length, settings.interval]);
  const scrolling = ["carousel", "filmstrip", "slideshow"].includes(settings.layout);
  return <section className={`wedding-section gallery-section module-gallery layout-${settings.layout}`} id="gallery">
    <div className="wedding-section-heading"><InvitationText as="h2" textId="gallery.heading">Những ngày có nhau</InvitationText><InvitationText as="p" textId="gallery.subtitle">Một chút kỷ niệm, một đời thương nhớ.</InvitationText></div>
    {!images.length ? <p className="gallery-empty">Album chưa có ảnh. Thêm những khoảnh khắc của bạn trong trình chỉnh sửa.</p> : <>
      {scrolling && <div className="gallery-strip-controls"><button aria-label="Cuộn album về trước" onClick={() => strip.current?.scrollBy({ left: -(strip.current.clientWidth * 0.8), behavior: reduced ? "instant" : "smooth" })}><ChevronLeft /></button><button aria-label="Cuộn album tiếp theo" onClick={() => strip.current?.scrollBy({ left: strip.current.clientWidth * 0.8, behavior: reduced ? "instant" : "smooth" })}><ChevronRight /></button>{settings.layout === "slideshow" && <button onClick={() => open(0)}><Maximize size={16} />Xem toàn màn hình</button>}</div>}
      <div ref={strip} className="module-gallery-images wedding-gallery" style={{ "--gallery-columns": settings.columns } as CSSProperties}>{images.map((photo, index) => <AnimatedElement key={photo.id} role="photo" settings={settings.animation === "profile" ? undefined : { preset: settings.animation === "none" ? "fade-in" : settings.animation, enabled: settings.animation !== "none" }}>
        <figure><button className="module-gallery-open" data-gallery-image-id={photo.id} onClick={() => open(index)} aria-label={`Mở ảnh ${index + 1}: ${photo.alt}`}><ModulePhoto image={{ ...photo, aspectRatio: settings.aspectRatio ?? (settings.layout === "slideshow" ? 16 / 9 : settings.layout === "editorial" && index % 3 === 2 ? 1.5 : photo.aspectRatio) }} /><span className="gallery-open-hint"><Maximize size={16} />Xem ảnh</span></button><InvitationText as="figcaption" textId={`gallery:${photo.id}:caption`} binding={`gallery:${photo.id}:caption`}>{photo.caption}</InvitationText></figure>
      </AnimatedElement>)}</div>
    </>}
    {isOpen && <dialog ref={dialog} className="wedding-gallery-dialog gallery-lightbox" aria-label="Album ảnh cưới" onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }} onKeyDown={(event) => {
      if (event.key === "ArrowLeft") { event.preventDefault(); setPlaying(false); move(-1); }
      if (event.key === "ArrowRight") { event.preventDefault(); setPlaying(false); move(1); }
    }}>
      {image && <><div className="gallery-dialog-toolbar"><span aria-live="polite">{(active ?? 0) + 1} / {images.length}</span><button aria-label="Thu nhỏ ảnh" disabled={zoom === 1} onClick={() => setZoom(Math.max(1, zoom - 0.5))}><ZoomOut /></button><button aria-label="Phóng to ảnh" disabled={zoom === 3} onClick={() => setZoom(Math.min(3, zoom + 0.5))}><ZoomIn /></button>
        {settings.slideshow && !reduced && <button aria-label={playing ? "Dừng trình chiếu" : "Phát trình chiếu"} onClick={() => setPlaying(!playing)}>{playing ? <Pause /> : <Play />}</button>}<button autoFocus aria-label="Đóng album ảnh" onClick={close}><X /></button></div>
        <div className={`gallery-dialog-stage${zoom > 1 ? " is-zoomed" : ""}`} onTouchStart={(event) => { start.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }} onTouchEnd={(event) => {
          if (!start.current || zoom !== 1) return;
          const dx = event.changedTouches[0].clientX - start.current.x; const dy = event.changedTouches[0].clientY - start.current.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { setPlaying(false); move(dx < 0 ? 1 : -1); }
          start.current = null;
        }}><div className="gallery-zoom-surface" style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}><ModulePhoto image={{ ...image, crop: "contain" }} /></div></div>
        <InvitationText as="p" textId={`gallery:lightbox:${image.id}:caption`} binding={`gallery:${image.id}:caption`} className="gallery-dialog-caption">{image.caption || image.alt}</InvitationText>
        <div className="gallery-dialog-navigation"><button aria-label="Ảnh trước" onClick={() => { setPlaying(false); move(-1); }}><ChevronLeft />Trước</button><button aria-label="Ảnh tiếp theo" onClick={() => { setPlaying(false); move(1); }}>Tiếp<ChevronRight /></button></div></>}
    </dialog>}
  </section>;
}
