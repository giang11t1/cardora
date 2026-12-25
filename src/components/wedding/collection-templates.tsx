
import { InvitationText } from "./InvitationText";
import { ArrowDown, Heart } from "lucide-react";
import { invitationAnchor } from "@/lib/wedding";
import { InvitationDate } from "./InvitationDate";
import { InvitationPhoto as Photo } from "./InvitationPhoto";
import { AnimatedElement } from "./animation/AnimatedElement";
import { WeddingCarAnimation } from "./animation/WeddingCarAnimation";
import { HeroInvitation } from "./animation/HeroInvitation";
import { ParallaxImage } from "./animation/ParallaxImage";
import { WeddingSections } from "./sections";
import { HeroBackground } from "./HeroBackground";
import { HeroLunarDate } from "./HeroLunarDate";
import type { WeddingTemplateProps } from "./templates";
import "./the-vow.css";
import "./just-married-typography.css";

function Names({ data }: Pick<WeddingTemplateProps, "data">) {
  return <HeroInvitation><h1><InvitationText as="b" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText><span>&</span><InvitationText as="b" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText></h1></HeroInvitation>;
}
function DateLine({ data }: Pick<WeddingTemplateProps, "data">) {
  return <><InvitationText as="p" textId="hero.date" binding="date" generated className="collection-date"><InvitationDate date={data} /></InvitationText><HeroLunarDate date={data.couple.date} /><a className="wedding-hero-link" href={invitationAnchor(data)}><InvitationText textId="hero.action">Cùng chung vui</InvitationText></a></>;
}
function Sections({ data, storageKey }: WeddingTemplateProps) {
  return <WeddingSections data={data} storageKey={storageKey} order={["countdown", "couple", "story", "gallery", "events", "rsvp", "guestbook", "gift", "closing"]} />;
}
export function LoveLetterTemplate({ data, storageKey }: WeddingTemplateProps) {
  return <div className="wedding-template collection-template wedding-letter">
    {data.sections.hero && <section className="wedding-hero letter-hero"><HeroBackground /><div className="letter-stamp"><Heart size={30} /><InvitationText textId="hero.stamp">Gửi người thương</InvitationText></div><div className="letter-sheet"><InvitationText as="p" textId="hero.salutation">Thân gửi bạn,</InvitationText><Names data={data} /><AnimatedElement settings={{ preset: "typewriter", duration: 1.8 }}><InvitationText as="p" textId="hero.headline" binding="headline" className="letter-handwriting">{data.couple.headline}</InvitationText></AnimatedElement><DateLine data={data} /></div><div className="letter-photograph"><AnimatedElement role="photo" animationId="hero-photo"><Photo src={data.couple.heroImage} alt="Khoảnh khắc cưới minh họa" preload /></AnimatedElement><InvitationText as="p" textId="hero.photo-note">Hẹn bạn trong ngày chung đôi.</InvitationText></div></section>}
    <Sections data={data} storageKey={storageKey} />
  </div>;
}
export function OurFilmTemplate({ data, storageKey }: WeddingTemplateProps) {
  return <div className="wedding-template collection-template wedding-film"><div className="film-grain" aria-hidden="true" />
    {data.sections.hero && <section className="wedding-hero film-hero"><HeroBackground /><div className="film-frame"><ParallaxImage><AnimatedElement role="photo" animationId="hero-photo"><Photo src={data.couple.heroImage} alt="Khung hình cưới minh họa" preload /></AnimatedElement></ParallaxImage><InvitationText as="span" textId="hero.film-caption" className="film-caption">Một bộ phim của hai chúng mình</InvitationText></div><div className="film-titles"><Names data={data} /><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText><DateLine data={data} /></div></section>}
    <Sections data={data} storageKey={storageKey} />
  </div>;
}
export function JustMarriedTemplate({ data, storageKey }: WeddingTemplateProps) {
  return <div className="wedding-template collection-template wedding-journey">
    {data.sections.hero && <section className="wedding-hero journey-hero"><HeroBackground /><div className="journey-ticket"><InvitationText as="p" textId="hero.title">Chuyến đi đẹp nhất bắt đầu từ hôm nay</InvitationText><Names data={data} /><div className="journey-photo"><Photo src={data.couple.heroImage} alt="Ảnh cưới minh họa trong vé hành trình" preload /></div><DateLine data={data} /></div><WeddingCarAnimation data={data} /></section>}
    <Sections data={data} storageKey={storageKey} />
  </div>;
}
export function TheVowTemplate({ data, storageKey }: WeddingTemplateProps) {
  return <div className="wedding-template collection-template wedding-vow">
    {data.sections.hero && <section className="wedding-hero vow-hero"><HeroBackground /><InvitationText as="p" textId="hero.title" className="vow-masthead">Lời hẹn trăm năm</InvitationText><div className="vow-spread"><div className="vow-copy"><InvitationText as="p" textId="hero.subtitle" className="vow-kicker">Chúng mình cưới</InvitationText><Names data={data} /><span className="vow-divider" aria-hidden="true">❧</span><InvitationText as="p" textId="hero.headline" binding="headline" className="vow-footnote">{data.couple.headline}</InvitationText><DateLine data={data} /></div><div className="vow-portrait"><ParallaxImage><AnimatedElement role="photo" animationId="hero-photo"><Photo src={data.couple.heroImage} alt="Trang ảnh cưới minh họa" preload /></AnimatedElement></ParallaxImage><span className="vow-portrait-ornament" aria-hidden="true">❧</span></div></div><a className="vow-scroll" href={data.sections.countdown ? "#wedding-calendar" : invitationAnchor(data)}><ArrowDown size={18} aria-hidden="true" /><InvitationText as="span" textId="hero.scroll" className="vow-visually-hidden">Cùng chung vui</InvitationText></a></section>}
    <Sections data={data} storageKey={storageKey} />
  </div>;
}
export function SecretGardenTemplate({ data, storageKey }: WeddingTemplateProps) {
  return <div className="wedding-template collection-template wedding-garden">
    {data.sections.hero && <section className="wedding-hero garden-hero"><HeroBackground /><BotanicalWreath /><div className="garden-portrait"><AnimatedElement role="photo" animationId="hero-photo"><Photo src={data.couple.heroImage} alt="Ảnh cưới minh họa trong vòm hoa" preload /></AnimatedElement></div><InvitationText as="p" textId="hero.title">Dưới vòm xanh, mình thành đôi</InvitationText><Names data={data} /><DateLine data={data} /></section>}
    <Sections data={data} storageKey={storageKey} />
  </div>;
}
export function AmourTemplate({ data, storageKey }: WeddingTemplateProps) {
  return <div className="wedding-template collection-template wedding-amour">
    {data.sections.hero && <section className="wedding-hero amour-hero"><HeroBackground /><svg className="amour-ribbon" viewBox="0 0 400 180" aria-hidden="true"><path d="M-20 120C130-80 95 200 200 75S280 190 420 20" fill="none" stroke="currentColor" strokeWidth="13" /></svg><div className="amour-photo"><AnimatedElement role="photo" animationId="hero-photo"><Photo src={data.couple.heroImage} alt="Ảnh cưới minh họa Amour" preload /></AnimatedElement></div><div className="amour-letter"><InvitationText as="p" textId="hero.title">Viết tiếp chuyện tình mình</InvitationText><Names data={data} /><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText><DateLine data={data} /></div></section>}
    <Sections data={data} storageKey={storageKey} />
  </div>;
}
function BotanicalWreath() {
  const leaves = [[70, 470], [43, 400], [35, 325], [45, 245], [72, 165], [110, 93]];
  return <AnimatedElement className="botanical-wreath" settings={{ preset: "rotate-in", duration: 2 }}><svg viewBox="0 0 400 560" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M92 520C-40 290 35 80 165 20M308 520C440 290 365 80 235 20" />
      {leaves.flatMap(([x, y], index) => [-1, 1].map((side) => <g key={`${side}-${index}`} transform={`translate(${side === -1 ? x : 400 - x},${y}) scale(${side === -1 ? 1 : -1},1) rotate(${-12 + index * 6})`}><path d="M0 0C-30-10-37-35-22-40C0-38 8-12 0 0Z" fill="#b0c3a5" /><path d="M0 0C18-6 33-24 22-32C7-36-5-13 0 0Z" fill="#c6d3b3" /><path d="M-20-35 0 0 20-28" strokeWidth=".7" /></g>))}
      {[165, 235].map((x) => <g key={x} transform={`translate(${x},28)`}>{[0, 72, 144, 216, 288].map((angle) => <ellipse key={angle} cx="0" cy="-9" rx="6" ry="12" transform={`rotate(${angle})`} fill="#ecd7c9" stroke="#b48b78" strokeWidth=".6" />)}<circle r="4" fill="#bca365" stroke="none" /></g>)}
    </g>
  </svg></AnimatedElement>;
}
