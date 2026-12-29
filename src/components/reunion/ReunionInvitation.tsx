"use client";

import { useEffect, useRef, useState } from "react";
import type { ReunionContent } from "@/lib/reunion-content";
import { ModulePhoto } from "@/components/wedding/modules/ModulePhoto";
import { GalleryTouchImage } from "@/components/wedding/modules/GalleryTouchImage";
import "./reunion.css";

function Countdown({ date, locale }: { date: string; locale: "vi" | "en" }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = now === null ? null : Math.max(0, Math.floor((Date.parse(date) - now) / 1000));
  const values = seconds === null ? null : [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  const labels = locale === "en" ? ["Days", "Hours", "Minutes", "Seconds"] : ["Ngày", "Giờ", "Phút", "Giây"];
  return <section className="reunion-countdown reunion-section" data-reunion-reveal>
    <h2>{locale === "en" ? "Counting down to our reunion" : "Đếm ngược ngày gặp lại"}</h2>
    <div className="reunion-countdown-grid">{labels.map((label, index) => <div key={label}><strong>{values ? String(values[index]).padStart(2, "0") : "—"}</strong><span>{label}</span></div>)}</div>
  </section>;
}

function MemoryAlbum({ images, locale }: { images: ReunionContent["gallery"]; locale: "vi" | "en" }) {
  const [active, setActive] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const open = active !== null && active < images.length;
  const move = (offset: number) => { setActive((current) => current === null ? null : (current + offset + images.length) % images.length); setZoom(1); };
  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current;
    element.showModal();
    return () => { element.close(); opener.current?.focus(); };
  }, [open]);
  return <section className="reunion-album reunion-section" data-reunion-reveal>
    <h2>{locale === "en" ? "Those days of our youth" : "Thanh xuân năm ấy"}</h2>
    {images.length === 0 ? <p>{locale === "en" ? "Add your memories in the editor." : "Thêm những tấm ảnh kỷ niệm trong trình chỉnh sửa."}</p> :
      <div className="reunion-album-grid">{images.map((image, index) => <figure key={image.id} data-reunion-reveal>
        <button type="button" className="reunion-photo-button" data-gallery-image-id={image.id} aria-label={`${locale === "en" ? "Open photo" : "Mở ảnh"} ${index + 1}: ${image.alt}`} onClick={(event) => { opener.current = event.currentTarget; setActive(index); setZoom(1); }}>
          <ModulePhoto image={image} />
        </button>
        <figcaption>{image.caption || image.alt}</figcaption>
      </figure>)}</div>}
    {open && active !== null && <dialog ref={dialog} className="reunion-lightbox" aria-label={locale === "en" ? "Memory album" : "Album kỷ niệm"} onCancel={(event) => { event.preventDefault(); setActive(null); }} onClick={(event) => { if (event.target === event.currentTarget) setActive(null); }} onKeyDown={(event) => {
      if (event.key === "ArrowLeft") move(-1);
      if (event.key === "ArrowRight") move(1);
    }}>
      <div className="reunion-lightbox-controls"><span>{active + 1} / {images.length}</span><button type="button" onClick={() => setZoom(Math.max(1, zoom - .5))} disabled={zoom === 1} aria-label={locale === "en" ? "Zoom out" : "Thu nhỏ ảnh"}>−</button><button type="button" onClick={() => setZoom(Math.min(4, zoom + .5))} disabled={zoom >= 4} aria-label={locale === "en" ? "Zoom in" : "Phóng to ảnh"}>+</button><button type="button" autoFocus onClick={() => setActive(null)} aria-label={locale === "en" ? "Close album" : "Đóng album"}>×</button></div>
      <GalleryTouchImage key={images[active].id} zoom={zoom} onZoom={setZoom} onSwipe={move}><ModulePhoto image={{ ...images[active], crop: "contain" }} eager /></GalleryTouchImage>
      <p>{images[active].caption || images[active].alt}</p>
      <div className="reunion-lightbox-controls"><button type="button" onClick={() => move(-1)}>{locale === "en" ? "Previous" : "Trước"}</button><button type="button" onClick={() => move(1)}>{locale === "en" ? "Next" : "Tiếp"}</button></div>
    </dialog>}
  </section>;
}

export function ReunionInvitation({ content, locale = "vi", showCountdown = false }: {
  content: ReunionContent; locale?: "vi" | "en"; showCountdown?: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  useEffect(() => {
    if (!root.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) { (entry.target as HTMLElement).dataset.reunionEntered = "true"; observer.unobserve(entry.target); }
    }), { threshold: .12 });
    root.current.querySelectorAll("[data-reunion-reveal]").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  const formatDate = (value: string, time = false) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", {
    timeZone: content.timezone, day: "numeric", month: "long", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(new Date(value));
  return <main className="reunion-invitation" ref={root}>
    <header className="reunion-cover" data-reunion-reveal>
      <p className="reunion-cover-label">{content.eventTitle}</p>
      <p className="reunion-cover-script">{locale === "en" ? "A day to return" : "Hẹn ngày"}</p>
      <h1>{locale === "en" ? "TOGETHER AGAIN" : "TRỞ VỀ"}</h1>
      <p className="reunion-anniversary">{content.anniversary}</p>
      {content.cover && <div className="reunion-cover-image" data-invitation-image-id="hero"><ModulePhoto image={content.cover} eager /></div>}
      <p className="reunion-class">{content.className}</p><p>{content.schoolName}</p><p>{content.academicYears}</p>
      <time dateTime={content.date}>{formatDate(content.date)}</time>
    </header>
    <section className="reunion-letter reunion-section" data-reunion-reveal><h2>{locale === "en" ? "Dear friend," : "Gửi bạn,"}</h2><p>{content.invitationLetter}</p></section>
    {showCountdown && <Countdown date={content.date} locale={locale} />}
    <section className="reunion-schedule reunion-section" data-reunion-reveal><h2>{locale === "en" ? "Our day together" : "Lịch trình gặp mặt"}</h2>
      <ol>{content.schedule.map((item) => <li key={item.id}><time>{item.time}</time><span>{item.title}</span></li>)}</ol>
    </section>
    <MemoryAlbum images={content.gallery} locale={locale} />
    <section className="reunion-locations reunion-section" data-reunion-reveal><h2>{locale === "en" ? "Where we meet" : "Địa điểm gặp mặt"}</h2>
      {content.locations.map((location) => <article key={location.id}><h3>{location.name}</h3><time dateTime={location.date}>{formatDate(location.date, true)}</time><p>{location.address}</p>
        <a href={location.mapsUrl || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(location.address)}`} target="_blank" rel="noopener noreferrer">{locale === "en" ? "Directions" : "Chỉ đường Google Maps"}</a>
        <button type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(location.address); setCopyStatus(locale === "en" ? "Address copied." : "Đã sao chép địa chỉ."); }
          catch { setCopyStatus(locale === "en" ? "Could not copy the address." : "Không thể sao chép địa chỉ."); }
        }}>{locale === "en" ? "Copy address" : "Sao chép địa chỉ"}</button>
      </article>)}<p role="status">{copyStatus}</p>
    </section>
    <footer className="reunion-closing" data-reunion-reveal><p>{content.closingMessage}</p><strong>{content.className}</strong>{content.organizerName && <span>{content.organizerName}</span>}{content.organizerContact && <span>{content.organizerContact}</span>}</footer>
  </main>;
}
