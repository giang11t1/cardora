"use client";

import { useId, useState } from "react";
import { Phone } from "lucide-react";
import { contactLinks, type ContactLink } from "@/lib/contact";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import "./contact.css";

function ContactIcon({ id }: { id: ContactLink["id"] }) {
  if (id === "hotline") return <Phone size={21} strokeWidth={1.8} aria-hidden="true" />;
  if (id === "facebook") return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073c0 6.026 4.388 11.02 10.125 11.927v-8.437H7.078v-3.49h3.047v-2.66c0-3.026 1.792-4.698 4.533-4.698 1.313 0 2.686.235 2.686.235v2.97H15.83c-1.49 0-1.955.931-1.955 1.887v2.266h3.328l-.532 3.49h-2.796V24C19.612 23.093 24 18.099 24 12.073z" /></svg>;
  // Official brand silhouettes from Simple Icons (CC0).
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">
    {id === "zalo" ? <path d="M12.49 10.2722v-.4496h1.3467v6.3218h-.7704a.576.576 0 01-.5763-.5729l-.0006.0005a3.273 3.273 0 01-1.9372.6321c-1.8138 0-3.2844-1.4697-3.2844-3.2823 0-1.8125 1.4706-3.2822 3.2844-3.2822a3.273 3.273 0 011.9372.6321l.0006.0005zM6.9188 7.7896v.205c0 .3823-.051.6944-.2995 1.0605l-.03.0343c-.0542.0615-.1815.206-.2421.2843L2.024 14.8h4.8948v.7682a.5764.5764 0 01-.5767.5761H0v-.3622c0-.4436.1102-.6414.2495-.8476L4.8582 9.23H.1922V7.7896h6.7266zm8.5513 8.3548a.4805.4805 0 01-.4803-.4798v-7.875h1.4416v8.3548H15.47zM20.6934 9.6C22.52 9.6 24 11.0807 24 12.9044c0 1.8252-1.4801 3.306-3.3066 3.306-1.8264 0-3.3066-1.4808-3.3066-3.306 0-1.8237 1.4802-3.3044 3.3066-3.3044zm-10.1412 5.253c1.0675 0 1.9324-.8645 1.9324-1.9312 0-1.065-.865-1.9295-1.9324-1.9295s-1.9324.8644-1.9324 1.9295c0 1.0667.865 1.9312 1.9324 1.9312zm10.1412-.0033c1.0737 0 1.945-.8707 1.945-1.9453 0-1.073-.8713-1.9436-1.945-1.9436-1.0753 0-1.945.8706-1.945 1.9436 0 1.0746.8697 1.9453 1.945 1.9453z" />
      : <path d="M.001 11.639C.001 4.949 5.241 0 12.001 0S24 4.95 24 11.639c0 6.689-5.24 11.638-12 11.638-1.21 0-2.38-.16-3.47-.46a.96.96 0 00-.64.05l-2.39 1.05a.96.96 0 01-1.35-.85l-.07-2.14a.97.97 0 00-.32-.68A11.39 11.389 0 01.002 11.64zm8.32-2.19l-3.52 5.6c-.35.53.32 1.139.82.75l3.79-2.87c.26-.2.6-.2.87 0l2.8 2.1c.84.63 2.04.4 2.6-.48l3.52-5.6c.35-.53-.32-1.13-.82-.75l-3.79 2.87c-.25.2-.6.2-.86 0l-2.8-2.1a1.8 1.8 0 00-2.61.48z" />}
  </svg>;
}

function ContactButton({ link }: { link: ContactLink }) {
  const { t } = useAppLocale();
  const tooltipId = useId();
  const [dismissed, setDismissed] = useState(false);
  return <a className={`contact-button contact-${link.id}`} href={link.href}
    target={link.external ? "_blank" : undefined} rel={link.external ? "noopener noreferrer" : undefined}
    aria-label={t(link.label)} aria-describedby={dismissed ? undefined : tooltipId}
    onKeyDown={(event) => { if (event.key === "Escape") setDismissed(true); }}
    onFocus={() => setDismissed(false)} onMouseEnter={() => setDismissed(false)}>
    <ContactIcon id={link.id} />
    {!dismissed && <span id={tooltipId} role="tooltip" className="contact-tooltip">{t(link.label)}</span>}
  </a>;
}

export function FloatingContactWidget({ hidden = false }: { hidden?: boolean }) {
  const { t } = useAppLocale();
  const links = contactLinks().filter((link) => link.id !== "facebook");
  if (!links.length) return null;
  return <nav className={`contact-widget${hidden ? " is-footer-visible" : ""}`} aria-label={t("Hỗ trợ khách hàng")} inert={hidden}>
    {links.map((link) => <div key={link.id} className={`contact-item contact-item-${link.id}`}><ContactButton link={link} /></div>)}
  </nav>;
}

export function FooterContactLinks() {
  const { t } = useAppLocale();
  const links = contactLinks();
  if (!links.length) return null;
  const names: Record<ContactLink["id"], string> = { zalo: "Zalo", messenger: "Messenger", hotline: "Hotline", facebook: "Facebook" };
  return <div className="footer-contact"><h3>{t("Liên hệ Cardora")}</h3><div className="footer-contact-list">
    {links.map((link) => <a key={link.id} href={link.href} target={link.external ? "_blank" : undefined}
      rel={link.external ? "noopener noreferrer" : undefined} aria-label={t(link.label)}><span className="footer-contact-icon"><ContactIcon id={link.id} /></span><span className="footer-contact-label"><span className="footer-contact-full">{t(link.label)}</span><span className="footer-contact-short">{names[link.id]}</span></span></a>)}
    </div>
  </div>;
}
