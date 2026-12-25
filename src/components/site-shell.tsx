"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, ArrowUpRight, Menu, X } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Logo } from "./logo";
import { MarketingReveal } from "./marketing-reveal";
import { AccountNav } from "./auth/AccountNav";
import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { HeaderLanguageSwitcher } from "@/components/i18n/HeaderLanguageSwitcher";
import { FloatingContactWidget, FooterContactLinks } from "./support/ContactLinks";
import { isContactPage } from "@/lib/contact";

export function Brand() {
  const { t } = useAppLocale();
  return <Link href="/" className="brand" aria-label={t("Cardora — trang chủ")}><Logo /></Link>;
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

export function SiteHeader({ footerVisible = false }: { footerVisible?: boolean }) {
  const { t, locale } = useAppLocale();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [showTop, setShowTop] = useState(false);
  const scrollState = useRef({ scrolled: false, showTop: false });
  const marketing = !path.startsWith("/editor/");
  useEffect(() => {
    if (!marketing) return;
    const update = () => {
      const next = { scrolled: window.scrollY > 60, showTop: window.scrollY > 500 };
      if (next.scrolled !== scrollState.current.scrolled) setScrolled(next.scrolled);
      if (next.showTop !== scrollState.current.showTop) setShowTop(next.showTop);
      scrollState.current = next;
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [marketing]);
  const links = [{ href: "/templates", label: "Mẫu thiệp cưới" }, { href: "/#how-it-works", label: "Cách hoạt động" }, { href: "/#atelier", label: "Thử thiết kế" }, { href: "/pricing", label: "Bảng giá" }];
  return <><header className={`site-header${marketing && scrolled ? " is-scrolled" : ""}`} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
    <div className="container header-inner">
      <Brand />
      <nav className="desktop-nav" aria-label={t("Điều hướng chính")}>{links.map((link) => <Link key={link.href} href={link.href} aria-current={path === link.href ? "page" : undefined}><T text={link.label} /></Link>)}</nav>
      <HeaderLanguageSwitcher key={path} />
      {marketing && <div className="account-nav-desktop"><AccountNav /></div>}
      <Link className="button button-small header-cta" href="/templates" aria-label={t("Tạo thiệp miễn phí")}><span className="header-cta-full"><T text="Tạo thiệp miễn phí" /></span><span className="header-cta-short" aria-hidden="true">{locale === "vi" ? "Tạo thiệp" : "Create"}</span><ArrowUpRight size={15} /></Link>
      <button className="menu-button" aria-label={t(open ? "Đóng menu" : "Mở menu")} aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
    </div>
    {marketing ? <div className={`mobile-nav-panel${open ? " is-open" : ""}`} inert={!open}><nav id="mobile-nav" className="mobile-nav" aria-label={t("Điều hướng di động")}>{links.map((link) => <Link key={link.href} href={link.href} onClick={() => setOpen(false)}><T text={link.label} /></Link>)}<Link href="/templates" onClick={() => setOpen(false)}><T text="Tạo thiệp miễn phí" /></Link><AccountNav mobile onNavigate={() => setOpen(false)} /></nav></div> : open && <nav id="mobile-nav" className="mobile-nav" aria-label={t("Điều hướng di động")}>{links.map((link) => <Link key={link.href} href={link.href} onClick={() => setOpen(false)}><T text={link.label} /></Link>)}<Link href="/templates" onClick={() => setOpen(false)}><T text="Tạo thiệp miễn phí" /></Link></nav>}
  </header>{marketing && <button className={`back-to-top${showTop && !footerVisible ? " is-visible" : ""}`} type="button" aria-label={t("Về đầu trang")} tabIndex={showTop && !footerVisible ? 0 : -1} onClick={scrollToTop}><ArrowUp size={21} /></button>}</>;
}

export function SiteFooter({ footerRef, marketing = true }: { footerRef?: RefObject<HTMLElement | null>; marketing?: boolean }) {
  const path = usePathname();
  return <footer className="site-footer" ref={footerRef}><div className="container footer-top">
    <div className="footer-brand"><Brand /><p><T text="Mỗi tấm thiệp, một câu chuyện." /><br /><T text="Làm nên từng khoảnh khắc đặc biệt." /></p></div>
    <div className="footer-nav"><h3><T text="Khám phá" /></h3><Link href="/templates"><T text="Bộ sưu tập thiệp" /></Link><Link href="/pricing"><T text="Bảng giá" /></Link><Link href="/#how-it-works"><T text="Cách hoạt động" /></Link></div>
    <div className="footer-nav"><h3>Cardora</h3><Link href="/#about"><T text="Về chúng mình" /></Link><Link href="/#faq"><T text="Câu hỏi thường gặp" /></Link><Link href="/templates"><T text="Trải nghiệm bản demo" /></Link><Link href="/thiep-cuoi-online"><T text="Thiệp cưới online" /></Link><Link href="/cam-nang"><T text="Cẩm nang thiệp cưới" /></Link></div>
    {isContactPage(path) && <FooterContactLinks />}
  </div><div className="container footer-bottom"><span>© {new Date().getUTCFullYear()} Cardora</span><span><T text={process.env.NODE_ENV === "production" ? "Thanh toán an toàn qua payOS" : "Bản trải nghiệm · Thanh toán chỉ dành cho kiểm thử"} /></span><span><T text="Được viết bằng yêu thương ♡" /></span>{marketing && <button className="footer-back-to-top" type="button" onClick={scrollToTop}><ArrowUp size={16} aria-hidden="true" /><T text="Về đầu trang" /></button>}</div></footer>;
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const marketing = !path.startsWith("/editor/");
  const footerRef = useRef<HTMLElement>(null);
  const [footerVisible, setFooterVisible] = useState(false);
  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) return;
    const observer = new IntersectionObserver(([entry]) => setFooterVisible(entry.isIntersecting));
    observer.observe(footer);
    return () => observer.disconnect();
  }, [path]);
  return <div className={`storefront${marketing ? " marketing" : ""}`}><SiteHeader footerVisible={footerVisible} />{marketing && <MarketingReveal />}{children}<SiteFooter footerRef={footerRef} marketing={marketing} />{isContactPage(path) && <FloatingContactWidget hidden={footerVisible} />}</div>;
}
