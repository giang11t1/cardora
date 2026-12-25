
import { InvitationText } from "./InvitationText";
import { ArrowDown, Heart } from "lucide-react";
import type { WeddingData } from "@/lib/wedding";
import { formatWeddingDate as formatDate, invitationAnchor } from "@/lib/wedding";
import { useInvitationLocale, T } from "@/components/i18n/LocaleProvider";
import { InvitationPhoto as Photo } from "./InvitationPhoto";
import { HeroInvitation as Entrance } from "./animation/HeroInvitation";
import { WeddingSections } from "./sections";
import { HeroBackground } from "./HeroBackground";
import { HeroLunarDate } from "./HeroLunarDate";
import "./dear-love.css";

export interface WeddingTemplateProps { data: WeddingData; storageKey: string }

export function HySuTemplate({ data, storageKey }: WeddingTemplateProps) {
  const { locale } = useInvitationLocale();
  const formatWeddingDate = (value: WeddingData) => formatDate(value, undefined, locale);
  return <div className="wedding-template wedding-traditional">
    {data.sections.hero && <section className="wedding-hero traditional-hero"><HeroBackground /><div className="oriental-corner corner-tl" /><div className="oriental-corner corner-tr" /><div className="oriental-corner corner-bl" /><div className="oriental-corner corner-br" /><Entrance className="traditional-invitation"><span className="double-happiness">囍</span><InvitationText as="p" textId="hero.salutation">Trân trọng báo hỷ</InvitationText><h1><InvitationText as="b" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText><span>&</span><InvitationText as="b" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText></h1><div className="traditional-hero-photo"><Photo src={data.couple.heroImage} alt={`Ảnh cưới minh họa ${data.couple.groom.name} và ${data.couple.bride.name}`} preload /></div><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText><InvitationText as="div" textId="hero.date" binding="date" generated className="traditional-date">{formatWeddingDate(data)}</InvitationText><HeroLunarDate date={data.couple.date} />    <a href={invitationAnchor(data)} className="wedding-hero-link"><T text="Kính mời chung vui" /> <ArrowDown size={16} /></a></Entrance></section>}
    <WeddingSections data={data} storageKey={storageKey} order={["countdown", "couple", "story", "events", "gallery", "rsvp", "guestbook", "gift", "closing"]} />
  </div>;
}

export function EternityTemplate({ data, storageKey }: WeddingTemplateProps) {
  const { locale } = useInvitationLocale();
  const formatWeddingDate = (value: WeddingData, options?: Intl.DateTimeFormatOptions) => formatDate(value, options, locale);
  return <div className="wedding-template wedding-eternity">
    {data.sections.hero && <section className="wedding-hero eternity-hero">
      <HeroBackground fallback={{ src: data.couple.heroImage, alt: `Ảnh cưới minh họa ${data.couple.groom.name} và ${data.couple.bride.name}` }} />
      <div className="eternity-overlay" aria-hidden="true" />
      <div className="eternity-arch" aria-hidden="true" />
      <div className="eternity-silk eternity-silk-left" aria-hidden="true" /><div className="eternity-silk eternity-silk-right" aria-hidden="true" />
      <div className="eternity-floral eternity-floral-top" aria-hidden="true" /><div className="eternity-floral eternity-floral-bottom" aria-hidden="true" />
      <Entrance className="eternity-invitation">
        <div className="eternity-rings" aria-hidden="true"><i /><i /></div>
        <InvitationText as="p" textId="hero.title">Ngày chúng mình chung đôi</InvitationText>
        <h1><InvitationText as="b" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText><span>&</span><InvitationText as="b" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText></h1>
        <InvitationText as="div" textId="hero.date" binding="date" generated className="eternity-date">{formatWeddingDate(data, { month: "long" })}</InvitationText><HeroLunarDate date={data.couple.date} /><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText>
        <a className="wedding-hero-link eternity-scroll" href={invitationAnchor(data)}><T text="Trân trọng mời bạn" /> <ArrowDown size={17} /></a>
      </Entrance>
    </section>}
    <WeddingSections data={data} storageKey={storageKey} order={["countdown", "couple", "gallery", "story", "events", "rsvp", "gift", "guestbook", "closing"]} />
  </div>;
}

export function DearLoveTemplate({ data, storageKey }: WeddingTemplateProps) {
  const { locale } = useInvitationLocale();
  const formatWeddingDate = (value: WeddingData) => formatDate(value, undefined, locale);
  return <div className="wedding-template wedding-dear">
    {data.sections.hero && <section className="wedding-hero dear-hero"><HeroBackground /><Entrance className="dear-invitation"><InvitationText as="p" textId="hero.title">Một lá thư dành cho bạn</InvitationText><h1><InvitationText as="b" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText><span>& <InvitationText as="b" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText></span></h1><div className="dear-hero-note"><Heart size={20} strokeWidth={1} /><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText><InvitationText as="span" textId="hero.date" binding="date" generated>{formatWeddingDate(data)}</InvitationText><HeroLunarDate date={data.couple.date} /></div>    <a className="wedding-hero-link" href={invitationAnchor(data)}><T text="Chúng mình cưới nhé" /> <ArrowDown size={16} /></a></Entrance><Photo src={data.couple.heroImage} alt={`Ảnh cưới minh họa ${data.couple.groom.name} và ${data.couple.bride.name}`} preload /><InvitationText as="span" textId="hero.side-note" className="dear-side-note">Một ngày thật đẹp. Một đời bên nhau.</InvitationText></section>}
    <WeddingSections data={data} storageKey={storageKey} order={["countdown", "story", "couple", "gallery", "events", "guestbook", "rsvp", "gift", "closing"]} />
  </div>;
}
