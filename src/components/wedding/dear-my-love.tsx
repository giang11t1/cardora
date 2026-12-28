"use client";

import { useEffect, useRef } from "react";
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
import { GiftSection, Guestbook, RsvpForm } from "./interactions";
import { useWeddingGuestbook } from "./effects/WeddingGuestbookProvider";
import { useGiftPreview } from "./gifts/GiftPreviewContext";
import { resolveWeddingDocument } from "@/lib/wedding-document";
import { visibleGiftRecipients } from "@/lib/wedding-gifts";
import { storyTextId } from "@/lib/invitation-text";
import { type WeddingData, type WeddingSection } from "@/lib/wedding";
import type { WeddingTemplateProps } from "./templates";
import "./dear-my-love.css";
import "./dear-my-love-stationery.css";

const order: Exclude<WeddingSection, "hero">[] = ["countdown", "story", "couple", "events", "gallery", "rsvp", "guestbook", "gift", "closing"];

function SectionEntrance({ section, enabled, children }: { section: WeddingSection; enabled: boolean; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    if (!enabled) {
      delete element.dataset.dmlEntered;
      element.querySelectorAll<HTMLElement>("[data-dml-entered]").forEach((target) => { delete target.dataset.dmlEntered; });
      return;
    }
    const selector = ".dml-story-item, .dml-person, .countdown-grid > div, .wedding-month, .venue-event, .module-gallery-images > .wedding-animated, .rsvp-section .wedding-section-heading, .dml-rsvp .wedding-form, .dml-guestbook blockquote, .dml-guestbook .wedding-form, .gift-section, .dml-closing";
    const targets = [element, ...element.querySelectorAll<HTMLElement>(selector)];
    if (new URLSearchParams(window.location.search).get("continuousEditor") === "true") {
      targets.forEach((target) => { target.dataset.dmlEntered = "true"; });
      return;
    }
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).dataset.dmlEntered = "true";
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0 });
    const observed = new WeakSet<Element>();
    const observe = (target: HTMLElement) => {
      if (!target.dataset.dmlEntered && !observed.has(target)) { observed.add(target); observer.observe(target); }
    };
    targets.forEach(observe);
    const mutations = new MutationObserver(() => element.querySelectorAll<HTMLElement>(selector).forEach(observe));
    if (section === "guestbook") mutations.observe(element, { childList: true, subtree: true });
    return () => { observer.disconnect(); mutations.disconnect(); };
  }, [enabled, section]);
  useEffect(() => {
    const element = root.current;
    if (!element || !enabled || section !== "countdown" || !("MutationObserver" in window)) return;
    const animations = new Set<Animation>();
    const observers = [...element.querySelectorAll<HTMLElement>(".countdown-grid strong")].map((number) => {
      const observer = new MutationObserver(() => {
        const bounds = number.getBoundingClientRect();
        if (window.document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
          element.closest('[data-dml-paused="true"]') || !number.parentElement?.dataset.dmlEntered ||
          bounds.bottom <= 0 || bounds.top >= window.innerHeight || typeof number.animate !== "function") return;
        const flip = number.animate([{ transform: "perspective(300px) rotateX(-18deg)" }, { transform: "perspective(300px) rotateX(0)" }], { duration: 250, easing: "ease-out" });
        animations.add(flip);
        flip.addEventListener("finish", () => animations.delete(flip), { once: true });
        flip.addEventListener("cancel", () => animations.delete(flip), { once: true });
      });
      observer.observe(number, { childList: true, characterData: true, subtree: true });
      return observer;
    });
    return () => { observers.forEach((observer) => observer.disconnect()); animations.forEach((flip) => flip.cancel()); };
  }, [enabled, section]);
  return <div ref={root} className="dml-entrance" data-dml-section={section}>{children}</div>;
}

function Story({ data }: { data: WeddingData }) {
  return <section className="wedding-section dml-story story-section">
    <header className="dml-heading"><span>Our little story ♡</span><InvitationText as="h2" textId="story.heading">Chuyện chúng mình</InvitationText><InvitationText as="p" textId="story.subtitle">Từ một lần gặp gỡ, đến một đời bên nhau.</InvitationText></header>
    <div className="dml-story-grid">{data.loveStory.map((moment, index) => {
      const id = storyTextId(moment, index);
      return <article className="dml-story-item" key={id}><figure><InvitationPhoto src={moment.image} imageId={`story-${index}`} alt={moment.title} sizes="(max-width: 700px) 85vw, 35vw" /><figcaption>with love, always</figcaption></figure><div><InvitationText as="span" textId={`story:${id}:date`} binding={`story:${id}:date`}>{moment.date}</InvitationText><InvitationText as="h3" textId={`story:${id}:title`} binding={`story:${id}:title`}>{moment.title}</InvitationText><InvitationText as="p" textId={`story:${id}:description`} binding={`story:${id}:description`}>{moment.description}</InvitationText></div></article>;
    })}</div>
  </section>;
}

function Couple({ data }: { data: WeddingData }) {
  return <section className="wedding-section dml-couple couple-section"><header className="dml-heading"><span>Better together</span><InvitationText as="h2" textId="couple.heading">Hai chúng mình</InvitationText><InvitationText as="p" textId="couple.subtitle">Hai người, hai thế giới. Một hành trình chung.</InvitationText></header>
    <div className="dml-people">{([["groom", data.couple.groom], ["bride", data.couple.bride]] as const).map(([role, person]) => <article className={`dml-person dml-${role}`} key={role}><figure><InvitationPhoto src={person.photo} imageId={role} alt={person.fullName} /><figcaption>{role === "groom" ? "the groom" : "the bride"}</figcaption></figure><div><InvitationText as="span" textId={`couple:${role}:label`}>{role === "groom" ? "Chú rể" : "Cô dâu"}</InvitationText><InvitationText as="h3" textId={`couple:${role}:name`} binding={role === "groom" ? "groomName" : "brideName"}>{person.fullName}</InvitationText><InvitationText as="p" textId={`couple:${role}:introduction`} binding={`couple:${role}:introduction`}>{person.introduction}</InvitationText></div></article>)}</div>
  </section>;
}

function Closing({ data }: { data: WeddingData }) {
  return <section className="wedding-section wedding-closing dml-closing"><InvitationPhoto src={data.couple.heroImage} imageId="closing-background" fallbackImageId="hero" alt="" sizes="100vw" /><div className="dml-closing-copy"><span>Forever starts here ♡</span><InvitationText as="h2" textId="closing.heading">Cảm ơn vì có bạn.</InvitationText><InvitationText as="p" textId="closing.message" binding="closingMessage">{data.couple.closingMessage}</InvitationText><h3><InvitationText textId="closing.groom" binding="groomName">{data.couple.groom.name}</InvitationText> &amp; <InvitationText textId="closing.bride" binding="brideName">{data.couple.bride.name}</InvitationText></h3><InvitationText as="span" textId="closing.date" binding="date" generated><InvitationDate date={data} /></InvitationText></div></section>;
}

export function DearMyLoveTemplate({ data, storageKey }: WeddingTemplateProps) {
  const animation = useWeddingAnimation();
  const { editor } = useWeddingGuestbook();
  const giftPreview = useGiftPreview();
  const document = resolveWeddingDocument(data, animation.document, "the-dear-my-love");
  const sections = document.sectionOrder?.filter((section) => section !== "hero") ?? order;
  return <div className="wedding-template dear-my-love" data-dml-motion={document.effects.scroll && document.sections.hero?.enabled !== false ? "on" : "off"} data-dml-paused={!animation.active || animation.paused ? "true" : undefined}>
    {data.sections.hero && <section className="wedding-hero dml-hero"><div className="dml-hero-photo"><InvitationPhoto src={data.couple.heroImage} alt="" sizes="100vw" preload /><HeroBackground /></div><div className="dml-hero-shade" aria-hidden="true" /><div className="dml-masthead"><span>The Dear My Love</span><span>THE WEDDING LETTER</span></div><span className="dml-hero-hearts" aria-hidden="true">♡　♥　♡</span><HeroInvitation className="dml-hero-copy"><p className="dml-script">A little note for you</p><div className="dml-display" aria-hidden="true">MARRY<br />ME<span>♡</span></div><h1><InvitationText as="span" textId="hero.groom" binding="groomName" className="hero-editable-text" data-hero-field="groomName">{data.couple.groom.name}</InvitationText><i> &amp; </i><InvitationText as="span" textId="hero.bride" binding="brideName" className="hero-editable-text" data-hero-field="brideName">{data.couple.bride.name}</InvitationText></h1><InvitationText as="p" textId="hero.headline" binding="headline">{data.couple.headline}</InvitationText><InvitationText as="p" textId="hero.date" binding="date" generated><InvitationDate date={data} /></InvitationText><HeroLunarDate date={data.couple.date} /></HeroInvitation></section>}
    {sections.map((section) => {
      if (!data.sections[section] && !(editor && section === "countdown")) return null;
      let content;
      switch (section) {
        case "countdown": content = <div className="dml-calendar"><div className="dml-script dml-calendar-title">Save the date ♡</div><WeddingCalendar document={editor ? { ...document, calendarSettings: { ...document.calendarSettings, countdown: data.sections.countdown && document.calendarSettings.countdown } } : document} weddingId={data.id} /></div>; break;
        case "story": content = <Story data={data} />; break;
        case "couple": content = <Couple data={data} />; break;
        case "events": content = <div className="dml-events"><p className="dml-script">A date to remember</p><WeddingVenues document={document} /></div>; break;
        case "gallery": content = <div className="dml-gallery"><WeddingGallery images={document.galleryImages} settings={document.gallerySettings} /></div>; break;
        case "rsvp": if (!data.rsvp.enabled) return null; content = <div className="dml-rsvp"><RsvpForm data={data} storageKey={storageKey} /></div>; break;
        case "guestbook": if ((!editor && !data.guestbook.enabled) || !document.liveWishes.guestbookEnabled) return null; content = <div className="dml-guestbook"><Guestbook data={data} storageKey={storageKey} /></div>; break;
        case "gift": if (!document.giftSettings.enabled || (!giftPreview && visibleGiftRecipients(document.giftSettings, data.gift.demo).length === 0)) return null; content = <div className="dml-gift"><GiftSection data={data} /></div>; break;
        case "closing": content = <Closing data={data} />; break;
      }
      return <AnimatedSection key={section} section={section}><SectionEntrance section={section} enabled={document.effects.scroll && document.sections[section]?.enabled !== false}>{content}</SectionEntrance></AnimatedSection>;
    })}
  </div>;
}
