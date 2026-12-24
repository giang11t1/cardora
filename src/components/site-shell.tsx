"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, ArrowUpRight, Heart, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

export function SiteHeader() {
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
  </header>{marketing && <button className={`back-to-top${showTop ? " is-visible" : ""}`} type="button" aria-label={t("Về đầu trang")} tabIndex={showTop ? 0 : -1} onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}><ArrowUp size={21} /></button>}</>;
}

export function SiteFooter() {
  const path = usePathname();
  return <footer className="site-footer"><div className="container footer-top">
    <div><Brand /><p><T text="Mỗi tấm thiệp, một câu chuyện." /><br /><T text="Làm nên từng khoảnh khắc đặc biệt." /></p>{isContactPage(path) && <FooterContactLinks />}</div>
    <div><h3><T text="Khám phá" /></h3><Link href="/templates"><T text="Bộ sưu tập thiệp" /></Link><Link href="/pricing"><T text="Bảng giá" /></Link><Link href="/#how-it-works"><T text="Cách hoạt động" /></Link></div>
    <div><h3>Cardora</h3><Link href="/#about"><T text="Về chúng mình" /></Link><Link href="/#faq"><T text="Câu hỏi thường gặp" /></Link><Link href="/templates"><T text="Trải nghiệm bản demo" /></Link><Link href="/thiep-cuoi-online"><T text="Thiệp cưới online" /></Link><Link href="/cam-nang"><T text="Cẩm nang thiệp cưới" /></Link></div>
    <div className="footer-note"><Heart size={22} strokeWidth={1} /><p><T text="Được chăm chút cho" /><br /><T text="những ngày hạnh phúc." /></p><span><T text="Thiết kế tại Việt Nam" /></span></div>
  </div><div className="container footer-bottom"><span>© {new Date().getUTCFullYear()} Cardora</span><span><T text={process.env.NODE_ENV === "production" ? "Thanh toán an toàn qua payOS" : "Bản trải nghiệm · Thanh toán chỉ dành cho kiểm thử"} /></span><span><T text="Được viết bằng yêu thương ♡" /></span></div></footer>;
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const marketing = !path.startsWith("/editor/");
  return <div className={`storefront${marketing ? " marketing" : ""}`}><SiteHeader />{marketing && <MarketingReveal />}{children}<SiteFooter />{isContactPage(path) && <FloatingContactWidget />}</div>;
}
