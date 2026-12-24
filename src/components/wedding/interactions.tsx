"use client";

import { InvitationText } from "./InvitationText";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { Check, Heart, LoaderCircle, Send, X, ChevronLeft, ChevronRight } from "lucide-react";
import { WeddingGiftBox } from "./gifts/WeddingGiftBox";
import { useGiftPreview } from "./gifts/GiftPreviewContext";
import { useWeddingAnimation } from "./animation/AnimationProvider";
import { resolveWeddingDocument } from "@/lib/wedding-document";
import { useDemoStorage } from "@/lib/demo-store";
import { localRsvpRecordSchema, validatePublicRsvp } from "@/lib/guest-rsvp";
import { formatWeddingDate, type WeddingData } from "@/lib/wedding";
import { Photo } from "../ui";
import { useWeddingGuestbook } from "./effects/WeddingGuestbookProvider";
import { AnimatedElement } from "./animation/AnimatedElement";
import { useInvitationLocale, T } from "@/components/i18n/LocaleProvider";
import { usePublicationGuestIdentity } from "./PublicationGuestIdentity";

export function useClock() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const update = () => setNow(Math.floor(Date.now() / 1000));
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, []);
  return now;
}

export function Countdown({ date }: { date: string }) {
  const now = useClock();
  const seconds = Math.max(0, Math.floor(new Date(date).getTime() / 1000) - now);
  const values = now ? [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60] : null;
  return <section className="wedding-countdown wedding-section"><InvitationText as="p" textId="countdown.heading">{now && seconds === 0 ? "Ngày hạnh phúc đã đến" : "Cùng đếm ngược đến ngày chung đôi"}</InvitationText><div className="countdown-grid">{["Ngày", "Giờ", "Phút", "Giây"].map((label, index) => <div key={label}><InvitationText as="strong" textId={`countdown:${["days", "hours", "minutes", "seconds"][index]}:value`} binding="date" generated>{values ? String(values[index]).padStart(2, "0") : "—"}</InvitationText><InvitationText as="span" textId={`countdown:${["days", "hours", "minutes", "seconds"][index]}:label`}>{label}</InvitationText></div>)}</div></section>;
}

type LocalRsvpRecord = { id: string; fullName: string; attending: boolean; attendeeCount: number; guestSide: "bride" | "groom" | "both"; submittedAt: string; eventResponses?: { eventId: string; attendeeCount: number }[] };
const emptyRsvps: LocalRsvpRecord[] = [];
const localRsvpRecordsSchema = z.array(localRsvpRecordSchema);
const subscribeLocation = () => () => {};
const publishedPathSlug = () => typeof window === "undefined" ? "" : window.location.pathname.match(/^\/w\/([a-z0-9]+(?:-[a-z0-9]+)*)$/)?.[1] ?? "";
const serverPublishedPathSlug = () => "";

export function RsvpForm({ data, storageKey }: { data: WeddingData; storageKey: string }) {
  const { t, locale } = useInvitationLocale();
  const { publicationId } = usePublicationGuestIdentity();
  const publishedSlug = useSyncExternalStore(subscribeLocation, publishedPathSlug, serverPublishedPathSlug);
  const storage = useDemoStorage(`${storageKey}:rsvp:v2`, localRsvpRecordsSchema, emptyRsvps);
  const [attending, setAttending] = useState(true);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const processing = useRef(false);
  const submissionKey = useRef("");
  const maxGuests = Math.min(100, Math.max(1, data.rsvp.maxGuests));
  const ceremonySelectionEnabled = data.rsvp.ceremonySelectionEnabled === true;
  return <section id="rsvp" className="wedding-section rsvp-section">
    <div className="wedding-section-heading"><MailHeart /><InvitationText as="h2" textId="rsvp.heading">Bạn sẽ đến chứ?</InvitationText><InvitationText as="p" textId="rsvp.subtitle">Sự hiện diện của bạn sẽ làm ngày vui thêm trọn vẹn.</InvitationText></div>
    {!publishedSlug && <InvitationText as="p" textId="rsvp.disclaimer" className="demo-disclaimer">Phản hồi thử nghiệm chỉ được lưu trên thiết bị này.</InvitationText>}
    <form className="wedding-form" onSubmit={async (event) => {
      event.preventDefault();
      if (processing.current || submitted) return;
      setStatus("");
      const form = event.currentTarget;
      const values = new FormData(form);
      const response = validatePublicRsvp({
        fullName: String(values.get("fullName") ?? ""), attending,
        attendeeCount: attending ? Number(values.get("attendeeCount") ?? 0) : 0,
        guestSide: String(values.get("guestSide") ?? "both"),
      }, maxGuests);
      if (!response.success) {
        setStatus(attending && Number(values.get("attendeeCount") ?? 0) > maxGuests ? "__limit__" : "Vui lòng kiểm tra lại thông tin.");
        return;
      }
      const selectedEventIds = ceremonySelectionEnabled && attending ? values.getAll("eventId").map(String) : [];
      if (ceremonySelectionEnabled && attending && (selectedEventIds.length === 0 || selectedEventIds.some((id) => !data.events.some((item) => item.id === id)))) {
        setStatus("Chọn ít nhất một buổi lễ.");
        return;
      }
      processing.current = true;
      setBusy(true);
      try {
        if (publishedSlug) {
          submissionKey.current ||= crypto.randomUUID();
          const result = await fetch("/api/rsvp", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              slug: publishedSlug,
              ...response.data,
              submissionKey: submissionKey.current,
              ...(publicationId ? { publicationId } : {}),
              ...(ceremonySelectionEnabled ? { eventResponses: selectedEventIds.map((eventId) => ({ eventId, attendeeCount: response.data.attendeeCount })) } : {}),
            }),
          });
          const payload = await result.json();
          if (!result.ok) throw new Error(payload.error ?? "Không thể gửi phản hồi.");
          setStatus("Cảm ơn bạn đã gửi lời hồi đáp!");
          setSubmitted(true);
        } else {
          if (storage.readError) throw new Error("Không thể lưu phản hồi thử nghiệm trên thiết bị này.");
          const record: LocalRsvpRecord = { id: crypto.randomUUID(), ...response.data, submittedAt: new Date().toISOString(), ...(ceremonySelectionEnabled ? { eventResponses: selectedEventIds.map((eventId) => ({ eventId, attendeeCount: response.data.attendeeCount })) } : {}) };
          if (!storage.save([...storage.value, record])) throw new Error(storage.error || "Không thể lưu phản hồi thử nghiệm.");
          setStatus("Đã lưu phản hồi thử nghiệm trên thiết bị này.");
        }
        form.reset();
        setAttending(true);
      } catch (failure) {
        setStatus(failure instanceof Error ? failure.message : "Không thể gửi phản hồi.");
      } finally { processing.current = false; setBusy(false); }
    }}>
      <label><InvitationText textId="rsvp.label.name">Họ và tên</InvitationText><input name="fullName" required maxLength={150} autoComplete="name" placeholder={t("Bạn tên là…")} /></label>
      <label><T text="Phản hồi" /><select value={attending ? "yes" : "no"} onChange={(event) => setAttending(event.target.value === "yes")}><option value="yes">{t("Tôi sẽ tham dự")}</option><option value="no">{t("Tôi không thể tham dự")}</option></select></label>
      {attending && <label><T text="Số người tham dự (bao gồm bạn)" /><input name="attendeeCount" type="number" min={1} max={maxGuests} step={1} defaultValue={1} required /></label>}
      {ceremonySelectionEnabled && attending && <fieldset className="wedding-rsvp-events">
        <legend><T text="Chọn các buổi lễ bạn sẽ tham dự" /></legend>
        {data.events.map((weddingEvent) => <label key={weddingEvent.id}>
          <input type="checkbox" name="eventId" value={weddingEvent.id} />
          <span>{weddingEvent.title}</span>
        </label>)}
      </fieldset>}
      <label><T text="Khách mời của" /><select name="guestSide" defaultValue="both"><option value="both">{t("Cả hai")}</option><option value="bride">{t("Cô dâu")}</option><option value="groom">{t("Chú rể")}</option></select></label>
      <button className="button wedding-button" disabled={busy || submitted} type="submit">{busy ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}{busy ? t("Đang gửi…") : <InvitationText textId="rsvp.submit">Gửi lời hồi đáp</InvitationText>}</button>
      <p className="form-hint"><InvitationText textId="rsvp.deadline-label">Vui lòng xác nhận trước</InvitationText> <InvitationText textId="rsvp.deadline" binding="rsvp:deadline" generated>{formatWeddingDate(data.rsvp.deadline, { timeZone: data.presentation?.calendarSettings.timezone ?? "Asia/Ho_Chi_Minh" }, locale)}</InvitationText>.</p>
    </form>
    {status && <p className={status.startsWith("Đã") || status.startsWith("Cảm ơn") ? "form-success" : "form-error"} role="status">{status === "__limit__" ? locale === "en" ? `This invitation allows up to ${maxGuests} guests.` : `Thiệp giới hạn tối đa ${maxGuests} người tham dự.` : t(status)}</p>}
    {storage.error && !publishedSlug && <p className="form-error" role="alert">{t(storage.error)}<button type="button" onClick={storage.reset}><T text="Xóa bản lưu thử nghiệm" /></button></p>}
    {storage.value.length > 0 && !publishedSlug && <div className="local-record"><Check size={15} /><span>{locale === "en" ? `${storage.value.length} demo responses on this device` : `${storage.value.length} phản hồi thử nghiệm trên thiết bị này`}</span><button type="button" onClick={storage.reset}><T text="Xóa phản hồi thử nghiệm" /></button></div>}
  </section>;
}

function MailHeart() { return <Heart size={28} strokeWidth={1} className="heading-heart" />; }

export function Guestbook({ storageKey }: { data: WeddingData; storageKey: string }) {
  const { t } = useInvitationLocale();
  const { entries, submit, busy, error, reset, latest, allowSubmissions, editor, persistent } = useWeddingGuestbook();
  const [status, setStatus] = useState("");
  return <section className="wedding-section guestbook-section" id="guestbook" data-guestbook-key={storageKey}><div className="wedding-section-heading"><InvitationText as="h2" textId="guestbook.heading">Những lời thương</InvitationText><InvitationText as="p" textId="guestbook.subtitle">Một lời chúc nhỏ, một kỷ niệm ở lại thật lâu.</InvitationText></div>{!persistent && <InvitationText as="p" textId="guestbook.disclaimer" className="demo-disclaimer">Sổ lưu bút demo · Lời chúc chỉ có trong phiên xem trước này.</InvitationText>}<div className="guestbook-entries">{!editor && entries.map((entry) => <blockquote key={entry.id}><Heart size={18} strokeWidth={1} /><p>{entry.message}</p><cite>{entry.name}</cite></blockquote>)}</div>
    {allowSubmissions && <form className="wedding-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      if (await submit(String(fields.get("name") ?? ""), String(fields.get("message") ?? ""), String(fields.get("website") ?? ""))) {
        setStatus(persistent ? "Đã gửi lời chúc." : "Đã gửi lời chúc demo. Lời chúc sẽ mất khi tải lại trang."); form.reset();
      } else setStatus("");
    }}><label><InvitationText textId="guestbook.label.name">Tên của bạn</InvitationText><input name="name" autoComplete="name" required maxLength={60} placeholder={t("Để chúng mình biết bạn là ai")} /></label><label><InvitationText textId="guestbook.label.message">Lời chúc của bạn</InvitationText><textarea name="message" required maxLength={500} rows={3} placeholder={t("Gửi hai bạn thật nhiều hạnh phúc…")} /></label><label className="wish-honeypot" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label><button type="submit" className="button wedding-button" disabled={busy || editor}><Heart size={16} /> <InvitationText textId="guestbook.submit">Gửi lời chúc</InvitationText></button></form>}
    {status && <p className={status.startsWith("Đã") ? "form-success" : "form-error"} role="status">{t(status)}</p>}
    {error && <p className="form-error" role="alert">{t(error)}</p>}
    {latest && !persistent && <button className="text-link reset-demo" onClick={reset}><T text="Xóa lời chúc demo của tôi" /></button>}
  </section>;
}

export function GiftSection({ data }: { data: WeddingData }) {
  const context = useWeddingAnimation();
  const preview = useGiftPreview();
  const document = resolveWeddingDocument(data, context.document, context.slug);
  return <WeddingGiftBox settings={document.giftSettings} demo={data.gift.demo} preview={preview} />;
}

export function Gallery({ data }: { data: WeddingData }) {
  const [selected, setSelected] = useState<number | null>(null);
  return <section className="wedding-section gallery-section" id="gallery"><div className="wedding-section-heading"><h2>Những ngày có nhau</h2><p>Mỗi bức ảnh, một mảnh ghép của hạnh phúc.</p></div><div className="wedding-gallery">{data.gallery.map((photo, index) => <button key={`${photo.src}-${index}`} aria-label={`Phóng to: ${photo.alt}`} onClick={() => setSelected(index)}><AnimatedElement role="photo" animationId={`gallery-${index}`}><Photo src={photo.src} alt={photo.alt} sizes="(max-width: 600px) 50vw, 33vw" /></AnimatedElement></button>)}</div>{selected !== null && <GalleryLightbox data={data} selected={selected} setSelected={setSelected} onClose={() => setSelected(null)} />}</section>;
}

function GalleryLightbox({ data, selected, setSelected, onClose }: { data: WeddingData; selected: number; setSelected: (index: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  const previous = () => setSelected((selected + data.gallery.length - 1) % data.gallery.length);
  const next = () => setSelected((selected + 1) % data.gallery.length);
  return <dialog ref={dialog} className="gallery-lightbox" onCancel={onClose} onClose={onClose} aria-label="Album ảnh cưới" onKeyDown={(event) => { if (event.key === "ArrowLeft") previous(); if (event.key === "ArrowRight") next(); }}>
    <button className="lightbox-close icon-button" onClick={onClose} aria-label="Đóng ảnh"><X /></button><button className="lightbox-prev icon-button" onClick={previous} aria-label="Ảnh trước"><ChevronLeft /></button><Photo src={data.gallery[selected].src} alt={data.gallery[selected].alt} className="lightbox-photo" sizes="90vw" /><button className="lightbox-next icon-button" onClick={next} aria-label="Ảnh tiếp theo"><ChevronRight /></button><p>{selected + 1} / {data.gallery.length} — {data.gallery[selected].alt}</p>
  </dialog>;
}
