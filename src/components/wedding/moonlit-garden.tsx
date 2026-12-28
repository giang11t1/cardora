"use client";

import { InvitationText } from "./InvitationText";
import { InvitationDate } from "./InvitationDate";
import { InvitationPhoto } from "./InvitationPhoto";
import { HeroBackground } from "./HeroBackground";
import { HeroLunarDate } from "./HeroLunarDate";
import { HeroInvitation } from "./animation/HeroInvitation";
import { AnimatedSection } from "./animation/AnimatedSection";
import { useWeddingAnimation } from "./animation/AnimationProvider";
import { WeddingCalendar } from "./modules/WeddingCalendar";
import { WeddingGallery } from "./modules/WeddingGallery";
import { WeddingVenues } from "./modules/WeddingVenues";
import { RsvpForm, Guestbook, GiftSection } from "./interactions";
import { useWeddingGuestbook } from "./effects/WeddingGuestbookProvider";
import { useGiftPreview } from "./gifts/GiftPreviewContext";
import { useInvitationLocale } from "../i18n/LocaleProvider";
import { invitationAnchor, type WeddingData, type WeddingSection } from "@/lib/wedding";
import { resolveWeddingDocument } from "@/lib/wedding-document";
import { visibleGiftRecipients } from "@/lib/wedding-gifts";
import { storyTextId } from "@/lib/invitation-text";
import { dateParts } from "@/lib/wedding-calendar";
import { moonlitAtmosphereImage } from "@/lib/moonlit-images";
import type { WeddingTemplateProps } from "./templates";
import "./moonlit-garden.css";

const order: Exclude<WeddingSection, "hero">[] = ["couple", "countdown", "story", "gallery", "events", "rsvp", "guestbook", "gift", "closing"];

function Beginning({ data }: { data: WeddingData }) {
  const { t } = useInvitationLocale();
  return <section className="moonlit-beginning moonlit-spread wedding-section couple-section">
    <header className="moonlit-chapter"><span>{t("Khởi đầu của chúng mình")}</span><InvitationText as="h2" textId="couple.heading">Hai chúng mình</InvitationText><InvitationText as="p" textId="couple.subtitle">Hai người, hai thế giới. Một hành trình chung.</InvitationText></header>
    <div className="moonlit-portraits">{[data.couple.groom, data.couple.bride].map((person, index) => {
      const role = index === 0 ? "groom" : "bride";
      return <article key={role} className={`moonlit-person moonlit-${role}`}>
        <figure><InvitationPhoto src={person.photo} imageId={role} alt={person.fullName} sizes="(max-width: 767px) 85vw, 40vw" /><figcaption><InvitationText textId={`couple:${role}:label`}>{index === 0 ? "Chú rể" : "Cô dâu"}</InvitationText></figcaption></figure>
        <div className="moonlit-person-copy"><InvitationText as="h3" textId={`couple:${role}:name`} binding={index === 0 ? "groomName" : "brideName"}>{person.fullName}</InvitationText><InvitationText as="p" textId={`couple:${role}:introduction`} binding={`couple:${role}:introduction`}>{person.introduction}</InvitationText></div>
      </article>;
    })}</div>
  </section>;
}

function Story({ data }: { data: WeddingData }) {
  const { t } = useInvitationLocale();
  return <section className="moonlit-story wedding-section story-section">
    <header className="moonlit-chapter moonlit-spread"><span>{t("Câu chuyện tình yêu")}</span><InvitationText as="h2" textId="story.heading">Chuyện chúng mình</InvitationText><InvitationText as="p" textId="story.subtitle">Từ một lần gặp gỡ, đến một đời bên nhau.</InvitationText></header>
    <div className="moonlit-story-sequence">{data.loveStory.map((moment, index) => {
      const id = storyTextId(moment, index);
      return <article className={`moonlit-story-moment moment-${index % 3}`} key={id}>
        <InvitationPhoto src={moment.image} imageId={`story-${index}`} alt={moment.title} sizes={index % 3 === 0 ? "100vw" : "(max-width: 767px) 90vw, 55vw"} />
        <div className="moonlit-story-copy"><InvitationText as="span" textId={`story:${id}:date`} binding={`story:${id}:date`}>{moment.date}</InvitationText><InvitationText as="h3" textId={`story:${id}:title`} binding={`story:${id}:title`}>{moment.title}</InvitationText><InvitationText as="p" textId={`story:${id}:description`} binding={`story:${id}:description`}>{moment.description}</InvitationText></div>
      </article>;
    })}</div>
  </section>;
}

function Closing({ data }: { data: WeddingData }) {
  const { t } = useInvitationLocale();
  return <section className="moonlit-finale wedding-closing wedding-section">
    <InvitationPhoto src={data.couple.heroImage} imageId="closing-background" fallbackImageId="hero" alt="" sizes="100vw" />
    <div className="moonlit-finale-copy"><span>{t("Dưới cùng một ánh trăng")}</span><InvitationText as="h2" textId="closing.heading">Cảm ơn vì có bạn.</InvitationText><InvitationText as="p" textId="closing.message" binding="closingMessage">{data.couple.closingMessage}</InvitationText><h3><InvitationText textId="closing.groom" binding="groomName">{data.couple.groom.name}</InvitationText><span> &amp; </span><InvitationText textId="closing.bride" binding="brideName">{data.couple.bride.name}</InvitationText></h3><InvitationText as="span" textId="closing.date" binding="date" generated><InvitationDate date={data} /></InvitationText></div>
  </section>;
}

export function MoonlitGardenTemplate({ data, storageKey }: WeddingTemplateProps) {
  const context = useWeddingAnimation();
  const { editor } = useWeddingGuestbook();
  const giftPreview = useGiftPreview();
  const { locale, t } = useInvitationLocale();
  const document = resolveWeddingDocument(data, context.document, "moonlit-garden");
  const date = dateParts(document.weddingDate, document.calendarSettings.timezone);
  const sections = document.sectionOrder?.filter((section) => section !== "hero") ?? order;
  return <div className="wedding-template moonlit-garden moonlit-editorial">
    {data.sections.hero && <section className="wedding-hero moonlit-hero">
      <div className="moonlit-hero-media"><InvitationPhoto src={data.couple.heroImage} alt={locale === "en" ? "Wedding portrait" : "Ảnh cưới"} sizes="100vw" preload /><HeroBackground /></div>
      <div className="moonlit-hero-shade" aria-hidden="true" />
      <div className="moonlit-masthead"><span>The Moonlit Garden</span><span>Korean Midnight Romance</span></div>
      <HeroInvitation className="moonlit-cover-copy">
        <InvitationText as="p" textId="hero.title">Một đêm trăng, một lời hẹn</InvitationText>
        <h1><InvitationText as="span" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText><i aria-hidden="true">&amp;</i><InvitationText as="span" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText></h1>
        <div className="moonlit-cover-details"><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText><InvitationText as="p" textId="hero.date" binding="date" generated><InvitationDate date={data} /></InvitationText><HeroLunarDate date={data.couple.date} /></div>
        <a className="wedding-hero-link" href={invitationAnchor(data)}><InvitationText textId="hero.action">Cùng chung vui</InvitationText><span aria-hidden="true">↓</span></a>
      </HeroInvitation>
    </section>}
    {sections.map((section) => {
      if (!data.sections[section] && !(editor && section === "countdown")) return null;
      let content;
      switch (section) {
        case "couple": content = <Beginning data={data} />; break;
        case "story": content = <Story data={data} />; break;
        case "countdown": content = <div className="moonlit-date-chapter"><div className="moonlit-date-display"><span>{t("Giữ ngày chung đôi")}</span><time dateTime={document.weddingDate}><b>{String(date.day).padStart(2, "0")}</b><i>/</i><b>{String(date.month).padStart(2, "0")}</b><small>{date.year}</small></time></div><WeddingCalendar document={editor ? { ...document, calendarSettings: { ...document.calendarSettings, countdown: data.sections.countdown && document.calendarSettings.countdown } } : document} weddingId={data.id} /></div>; break;
        case "gallery": content = <div className="moonlit-moments"><div className="moonlit-caption">{t("Khoảnh khắc của chúng mình")}</div><WeddingGallery images={document.galleryImages} settings={document.gallerySettings} /></div>; break;
        case "events": content = <div className="moonlit-night"><figure className="moonlit-night-photo"><InvitationPhoto src={moonlitAtmosphereImage} imageId="moonlit-atmosphere" alt={locale === "en" ? "Wedding reception by candlelight" : "Không gian tiệc cưới"} sizes="100vw" /><figcaption>{t("Một đêm đáng nhớ")}</figcaption></figure><WeddingVenues document={document} /></div>; break;
        case "rsvp": if (!data.rsvp.enabled) return null; content = <div className="moonlit-letter"><div className="moonlit-caption">{t("Một lá thư gửi bạn")}</div><RsvpForm data={data} storageKey={storageKey} /></div>; break;
        case "guestbook": if ((!editor && !data.guestbook.enabled) || !document.liveWishes.guestbookEnabled) return null; content = <div className="moonlit-guestbook"><Guestbook data={data} storageKey={storageKey} /></div>; break;
        case "gift": if (!document.giftSettings.enabled || (!giftPreview && visibleGiftRecipients(document.giftSettings, data.gift.demo).length === 0)) return null; content = <div className="moonlit-stationery"><div className="moonlit-caption">{t("Gửi trọn yêu thương")}</div><GiftSection data={data} /></div>; break;
        case "closing": content = <Closing data={data} />; break;
      }
      return <AnimatedSection key={section} section={section}>{content}</AnimatedSection>;
    })}
  </div>;
}
