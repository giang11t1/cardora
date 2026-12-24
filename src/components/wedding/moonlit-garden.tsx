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
      <div className="moonlit-hero-media">
        <InvitationPhoto src={data.couple.heroImage} alt="Ảnh cưới" sizes="100vw" preload />
        <HeroBackground />
      </div>
      <div className="moonlit-hero-shade" aria-hidden="true" />
      <div className="moonlit-frame">
        <HeroInvitation className="moonlit-copy">
          <InvitationText as="p" textId="hero.title">Một đêm trăng, một lời hẹn</InvitationText>
          <h1>
            <InvitationText as="b" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText>
            <span>&amp;</span>
            <InvitationText as="b" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText>
          </h1>
          <div className="moonlit-hero-details"><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText>
          <InvitationText as="p" textId="hero.date" binding="date" generated><InvitationDate date={data} /></InvitationText></div>
          <HeroLunarDate date={data.couple.date} />
          <a className="wedding-hero-link" href={invitationAnchor(data)}><InvitationText textId="hero.action">Cùng chung vui</InvitationText></a>
        </HeroInvitation>
      </div>
    </section>}
    <WeddingSections data={data} storageKey={storageKey} order={["couple", "story", "countdown", "gallery", "events", "rsvp", "guestbook", "gift", "closing"]} />
  </div>;
}
