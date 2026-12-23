import { InvitationText } from "./InvitationText";
import { InvitationDate } from "./InvitationDate";
import { InvitationPhoto } from "./InvitationPhoto";
import { HeroBackground } from "./HeroBackground";
import { HeroLunarDate } from "./HeroLunarDate";
import { HeroInvitation } from "./animation/HeroInvitation";
import { WeddingSections } from "./sections";
import { invitationAnchor } from "@/lib/wedding";
import type { WeddingTemplateProps } from "./templates";
import "./moonlit-garden.css";

export function MoonlitGardenTemplate({ data, storageKey }: WeddingTemplateProps) {
  return <div className="wedding-template moonlit-garden">
    {data.sections.hero && <section className="wedding-hero moonlit-hero">
      <HeroBackground />
      <div className="moonlit-sky" aria-hidden="true" />
      <div className="moonlit-moon" aria-hidden="true" />
      <div className="moonlit-frame">
        <HeroInvitation className="moonlit-copy">
          <InvitationText as="p" textId="hero.title">Một đêm trăng, một lời hẹn</InvitationText>
          <h1>
            <InvitationText as="b" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText>
            <span>&amp;</span>
            <InvitationText as="b" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText>
          </h1>
          <InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText>
          <InvitationText as="p" textId="hero.date" binding="date" generated><InvitationDate date={data} /></InvitationText>
          <HeroLunarDate date={data.couple.date} />
          <a className="wedding-hero-link" href={invitationAnchor(data)}><InvitationText textId="hero.action">Cùng chung vui</InvitationText></a>
        </HeroInvitation>
        <div className="moonlit-portrait"><InvitationPhoto src={data.couple.heroImage} alt="Ảnh cưới" preload /></div>
      </div>
      <svg className="moonlit-branches" viewBox="0 0 400 650" fill="none" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="1.5">
          <path d="M-20 620C90 510 25 390 120 284S167 100 210-20M58 502C140 478 158 420 184 366M94 331C45 301 50 240 32 195M145 211C191 190 205 138 246 100" />
          <path d="M74 470c-42-6-44-31-59-41 31-4 49 9 59 41Zm33-117c-32-14-35-41-34-60 25 13 40 33 34 60Zm54-129c-11-34 2-59 18-72 8 28 1 54-18 72Zm-16 214c25-26 49-26 68-22-12 22-38 34-68 22Z" fill="currentColor" opacity=".36" />
        </g>
        <g fill="#f1dfbf">
          <circle cx="32" cy="195" r="5" /><circle cx="184" cy="366" r="4" /><circle cx="246" cy="100" r="5" />
          <path d="M72 354c-19-24-9-33 0-19 9-14 19-5 0 19Zm111-138c-19-24-9-33 0-19 9-14 19-5 0 19Z" opacity=".85" />
        </g>
      </svg>
    </section>}
    <WeddingSections data={data} storageKey={storageKey} order={["countdown", "story", "gallery", "couple", "events", "rsvp", "guestbook", "gift", "closing"]} />
  </div>;
}
