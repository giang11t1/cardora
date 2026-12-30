"use client";

import { InvitationText } from "../InvitationText";

import { useEffect, useRef, useState } from "react";
import { Copy, MapPin, Navigation } from "lucide-react";
import { directionsUrl, isGoogleMapsUrl, type WeddingEvent } from "@/lib/wedding-modules";
import { lunarWeddingDateLabel } from "@/lib/wedding-calendar";
import type { ResolvedWeddingDocument } from "@/lib/wedding-document";
import { ModulePhoto } from "./ModulePhoto";
import { useInvitationLocale, T } from "@/components/i18n/LocaleProvider";

export function VenueMap({ event }: { event: Pick<WeddingEvent, "title" | "venue" | "embedUrl"> }) {
  const { t } = useInvitationLocale();
  const [status, setStatus] = useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [interactive, setInteractive] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const supported = isGoogleMapsUrl(event.embedUrl, true);
  useEffect(() => {
    const element = root.current;
    if (!element || !supported) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setStatus("loading"); observer.disconnect(); } }, { rootMargin: "150px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [supported, event.embedUrl]);
  useEffect(() => {
    if (status !== "loading") return;
    const timeout = setTimeout(() => setStatus("error"), 12000);
    return () => clearTimeout(timeout);
  }, [status]);
  return <div ref={root} className="venue-map">
      {status === "loading" && <p role="status"><T text="Đang tải bản đồ…" /></p>}
      {status === "error" ? <div role="status"><p><T text="Không xác nhận được bản đồ. Trình duyệt có thể đã chặn nội dung Google; chỉ đường vẫn dùng được." /></p><button onClick={() => setStatus("loading")}><T text="Thử tải lại bản đồ" /></button></div> : status !== "idle" && <><button className="venue-map-activate" aria-pressed={interactive} onClick={() => setInteractive(!interactive)}>{t(interactive ? "Khóa bản đồ để cuộn thiệp" : "Bật tương tác bản đồ")}</button><iframe title={`${t("Bản đồ")} ${event.title}: ${event.venue}`} src={event.embedUrl} loading="lazy" referrerPolicy="no-referrer" allowFullScreen tabIndex={interactive ? 0 : -1} style={{ pointerEvents: interactive ? "auto" : "none" }} onLoad={() => setStatus("loaded")} onError={() => setStatus("error")} /></>}
  </div>;
}
export function WeddingVenues({ document }: { document: ResolvedWeddingDocument }) {
  const [notice, setNotice] = useState("");
  const { t, locale } = useInvitationLocale();
  return <section className="wedding-section events-section wedding-venues" id="events">
    <div className="wedding-section-heading"><InvitationText as="h2" textId="events.heading">Hẹn bạn ngày chung vui</InvitationText><InvitationText as="p" textId="events.subtitle">Trân trọng kính mời bạn và gia đình.</InvitationText></div>
    <div className="wedding-events">{document.weddingEvents.filter((event) => event.visible).map((event) => <article key={event.id} className={`venue-event venue-${event.kind}`}>
      {event.image && document.venueSettings.photos && <div data-invitation-image-id={`venue:${event.id}`}><ModulePhoto image={{ src: event.image, alt: `Địa điểm ${event.venue}`, focalX: 50, focalY: 50, crop: "cover", aspectRatio: 1.5 }} /></div>}
      <div className="venue-details"><InvitationText as="span" textId={`event:${event.id}:family`} binding={`event:${event.id}:family`} className="event-family">{t(event.family === "bride" ? "Nhà gái" : event.family === "groom" ? "Nhà trai" : "Hai gia đình")}</InvitationText><InvitationText as="h3" textId={`event:${event.id}:title`} binding={`event:${event.id}:title`}>{event.title}</InvitationText>
        <InvitationText as="time" textId={`event:${event.id}:date`} binding={`event:${event.id}:date`} generated dateTime={event.date}>{new Intl.DateTimeFormat(locale === "en" ? "en-US" : "vi-VN", { timeZone: event.timezone, dateStyle: "long", timeStyle: "short" }).format(new Date(event.date))}</InvitationText>{document.calendarSettings.lunar && <span className="event-lunar-date">{lunarWeddingDateLabel(event.date, event.timezone, false, locale)}</span>}
        <InvitationText as="h4" textId={`event:${event.id}:venue`} binding={`event:${event.id}:venue`}>{event.venue}</InvitationText><InvitationText as="p" textId={`event:${event.id}:address`} binding={`event:${event.id}:address`}><MapPin size={16} />{event.address}</InvitationText>{event.description && <InvitationText as="p" textId={`event:${event.id}:description`} binding={`event:${event.id}:description`}>{event.description}</InvitationText>}
        <div className="module-actions"><a href={directionsUrl(event)} target="_blank" rel="noopener noreferrer"><Navigation size={15} /><T text="Chỉ đường Google Maps" /></a>
          <button onClick={async () => { try { await navigator.clipboard.writeText(event.address); setNotice(`__copied__${event.venue}`); } catch { setNotice("Không sao chép được. Hãy chọn địa chỉ hiển thị và sao chép thủ công."); } }}><Copy size={15} /><T text="Sao chép địa chỉ" /></button>
          </div>
      </div>
      {event.mapVisible && document.venueSettings.embed && isGoogleMapsUrl(event.embedUrl, true) && <VenueMap key={event.embedUrl} event={event} />}
    </article>)}</div>
    <p role="status" className="venue-notice">{notice.startsWith("__copied__") ? locale === "en" ? `Copied address for ${notice.slice(10)}.` : `Đã sao chép địa chỉ ${notice.slice(10)}.` : t(notice)}</p><InvitationText as="p" textId="events.disclaimer" className="demo-disclaimer">Thông tin gia đình và địa điểm là hư cấu, chỉ dùng minh họa. Bản đồ Google là nội dung bên ngoài.</InvitationText>
  </section>;
}
