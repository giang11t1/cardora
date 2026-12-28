"use client";

import { InvitationText } from "./InvitationText";
import { storyTextId } from "@/lib/invitation-text";

import { Heart, MapPin, CalendarDays, ArrowUpRight } from "lucide-react";
import { formatWeddingDate, mapUrl, type WeddingData, type WeddingSection } from "@/lib/wedding";
import { InvitationPhoto as Photo } from "./InvitationPhoto";
import { Countdown, Gallery, GiftSection, Guestbook, RsvpForm } from "./interactions";
import { AnimatedSection } from "./animation/AnimatedSection";
import { useWeddingAnimation } from "./animation/AnimationProvider";
import { resolveWeddingDocument } from "@/lib/wedding-document";
import { WeddingCalendar } from "./modules/WeddingCalendar";
import { WeddingVenues } from "./modules/WeddingVenues";
import { WeddingGallery } from "./modules/WeddingGallery";
import { visibleGiftRecipients } from "@/lib/wedding-gifts";
import { useGiftPreview } from "./gifts/GiftPreviewContext";
import { useWeddingGuestbook } from "./effects/WeddingGuestbookProvider";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function CoupleSection({ data }: { data: WeddingData }) {
  return <section className="wedding-section couple-section"><div className="wedding-section-heading"><InvitationText as="h2" textId="couple.heading">Hai chúng mình</InvitationText><InvitationText as="p" textId="couple.subtitle">Hai người, hai thế giới. Một hành trình chung.</InvitationText></div><div className="couple-grid">{[data.couple.groom, data.couple.bride].map((person, index) => <article key={index}><Photo imageId={index === 0 ? "groom" : "bride"} src={person.photo} alt={`Ảnh minh họa ${index === 0 ? "chú rể" : "cô dâu"} ${person.name}`} /><div><InvitationText as="span" textId={`couple:${index === 0 ? "groom" : "bride"}:label`}>{index === 0 ? "Chú rể" : "Cô dâu"}</InvitationText><InvitationText as="h3" textId={`couple:${index === 0 ? "groom" : "bride"}:name`} binding={index === 0 ? "groomName" : "brideName"}>{person.fullName}</InvitationText><InvitationText as="p" textId={`couple:${index === 0 ? "groom" : "bride"}:introduction`} binding={`couple:${index === 0 ? "groom" : "bride"}:introduction`}>{person.introduction}</InvitationText></div></article>)}</div></section>;
}

export function StorySection({ data }: { data: WeddingData }) {
  return <section className="wedding-section story-section"><div className="wedding-section-heading"><InvitationText as="h2" textId="story.heading">Chuyện chúng mình</InvitationText><InvitationText as="p" textId="story.subtitle">Từ một lần gặp gỡ, đến một đời bên nhau.</InvitationText></div><div className="love-timeline">{data.loveStory.map((moment, index) => <article key={storyTextId(moment, index)}><Photo imageId={`story-${index}`} src={moment.image} alt={`Ảnh minh họa: ${moment.title}`} /><div><InvitationText as="span" textId={`story:${storyTextId(moment, index)}:date`} binding={`story:${storyTextId(moment, index)}:date`}>{moment.date}</InvitationText><InvitationText as="h3" textId={`story:${storyTextId(moment, index)}:title`} binding={`story:${storyTextId(moment, index)}:title`}>{moment.title}</InvitationText><InvitationText as="p" textId={`story:${storyTextId(moment, index)}:description`} binding={`story:${storyTextId(moment, index)}:description`}>{moment.description}</InvitationText></div><Heart size={18} className="timeline-heart" strokeWidth={1} /></article>)}</div></section>;
}

export function EventsSection({ data }: { data: WeddingData }) {
  return <section className="wedding-section events-section" id="events"><div className="wedding-section-heading"><h2>Hẹn bạn ngày chung vui</h2><p>Trân trọng kính mời bạn và gia đình.</p></div><div className="wedding-events">{data.events.map((event) => <article key={event.id}><span className="event-family">{event.family === "bride" ? "Nhà gái" : event.family === "groom" ? "Nhà trai" : "Hai gia đình"}</span><h3>{event.title}</h3><p className="event-time"><CalendarDays size={17} />{formatWeddingDate(event.date, { hour: "2-digit", minute: "2-digit" })}</p><h4>{event.venue}</h4><p><MapPin size={17} />{event.address}</p><a href={mapUrl(event.address)} target="_blank" rel="noopener noreferrer" className="text-link">Xem bản đồ <ArrowUpRight size={15} /></a></article>)}</div><p className="demo-disclaimer">Thông tin gia đình và địa điểm là hư cấu, chỉ dùng minh họa.</p></section>;
}

export function ClosingSection({ data }: { data: WeddingData }) {
  const { slug } = useWeddingAnimation();
  const { locale } = useInvitationLocale();
  const date = formatWeddingDate(data, undefined, locale);
  return <section className="wedding-section wedding-closing">{(slug === "the-eternity" || slug === "moonlit-garden" || slug === "the-vow") && <div className={slug === "moonlit-garden" ? "moonlit-closing-photo" : slug === "the-vow" ? "vow-closing-photo" : "eternity-closing-photo"} aria-hidden="true"><Photo src={data.couple.heroImage} imageId="closing-background" fallbackImageId="hero" alt="" sizes="100vw" /></div>}<Heart size={30} strokeWidth={1} /><InvitationText as="h2" textId="closing.heading">Cảm ơn vì có bạn.</InvitationText><InvitationText as="p" textId="closing.message" binding="closingMessage">{data.couple.closingMessage}</InvitationText><h3><InvitationText textId="closing.groom" binding="groomName">{data.couple.groom.name}</InvitationText> &amp; <InvitationText textId="closing.bride" binding="brideName">{data.couple.bride.name}</InvitationText></h3><InvitationText as="span" textId="closing.date" binding="date" generated>{date}</InvitationText></section>;
}

const sectionComponents = {
  countdown: Countdown,
  couple: CoupleSection,
  story: StorySection,
  gallery: Gallery,
  events: EventsSection,
  rsvp: RsvpForm,
  guestbook: Guestbook,
  gift: GiftSection,
  closing: ClosingSection,
};

export function WeddingSections({ data, storageKey, order }: { data: WeddingData; storageKey: string; order: Exclude<WeddingSection, "hero">[] }) {
  const context = useWeddingAnimation();
  const giftPreview = useGiftPreview();
  const { editor } = useWeddingGuestbook();
  const document = resolveWeddingDocument(data, context.document, context.slug);
  const sectionOrder = document.sectionOrder?.filter((section) => section !== "hero") ?? order;
  return <>{sectionOrder.map((section) => {
    if (!data.sections[section] && !(editor && section === "countdown")) return null;
    if (section === "countdown") return <AnimatedSection key={section} section={section}><WeddingCalendar document={editor ? { ...document, calendarSettings: { ...document.calendarSettings, countdown: data.sections.countdown && document.calendarSettings.countdown } } : document} weddingId={data.id} /></AnimatedSection>;
    if (section === "events") return <AnimatedSection key={section} section={section}><WeddingVenues document={document} /></AnimatedSection>;
    if (section === "gallery") return <AnimatedSection key={section} section={section}><WeddingGallery images={document.galleryImages} settings={document.gallerySettings} /></AnimatedSection>;
    if (section === "rsvp") return data.rsvp.enabled ? <AnimatedSection key={section} section={section}><RsvpForm data={data} storageKey={storageKey} /></AnimatedSection> : null;
    if (section === "guestbook") return (editor || data.guestbook.enabled) && document.liveWishes.guestbookEnabled ? <AnimatedSection key={section} section={section}><Guestbook data={data} storageKey={storageKey} /></AnimatedSection> : null;
    if (section === "gift" && (!document.giftSettings.enabled || (!giftPreview && visibleGiftRecipients(document.giftSettings, data.gift.demo).length === 0))) return null;
    const Section = sectionComponents[section];
    return <AnimatedSection key={section} section={section}><Section data={data} /></AnimatedSection>;
  })}</>;
}
