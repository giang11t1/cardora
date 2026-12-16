"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, ArrowUpRight, Heart, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Logo } from "./logo";
import { MarketingReveal } from "./marketing-reveal";
import { AccountNav } from "./auth/AccountNav";

export function Brand() {
  return <Link href="/" className="brand" aria-label="Cardora — trang chủ"><Logo /></Link>;
}

export function SiteHeader() {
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
      <nav className="desktop-nav" aria-label="Điều hướng chính">{links.map((link) => <Link key={link.href} href={link.href} aria-current={path === link.href ? "page" : undefined}>{link.label}</Link>)}</nav>
      {marketing && <div className="account-nav-desktop"><AccountNav /></div>}
      <Link className="button button-small header-cta" href="/templates" aria-label="Tạo thiệp miễn phí"><span className="header-cta-full">Tạo thiệp miễn phí</span><span className="header-cta-short" aria-hidden="true">Tạo thiệp</span><ArrowUpRight size={15} /></Link>
      <button className="menu-button" aria-label={open ? "Đóng menu" : "Mở menu"} aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
    </div>
    {marketing ? <div className={`mobile-nav-panel${open ? " is-open" : ""}`} inert={!open}><nav id="mobile-nav" className="mobile-nav" aria-label="Điều hướng di động">{links.map((link) => <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>{link.label}</Link>)}<Link href="/templates" onClick={() => setOpen(false)}>Tạo thiệp miễn phí</Link><AccountNav mobile onNavigate={() => setOpen(false)} /></nav></div> : open && <nav id="mobile-nav" className="mobile-nav" aria-label="Điều hướng di động">{links.map((link) => <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>{link.label}</Link>)}<Link href="/templates" onClick={() => setOpen(false)}>Tạo thiệp miễn phí</Link></nav>}
  </header>{marketing && <button className={`back-to-top${showTop ? " is-visible" : ""}`} type="button" aria-label="Về đầu trang" tabIndex={showTop ? 0 : -1} onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}><ArrowUp size={21} /></button>}</>;
}

export function SiteFooter() {
  return <footer className="site-footer"><div className="container footer-top">
    <div><Brand /><p>Mỗi tấm thiệp, một câu chuyện.<br />Make every moment special.</p></div>
    <div><h3>Khám phá</h3><Link href="/templates">Bộ sưu tập thiệp</Link><Link href="/pricing">Bảng giá</Link><Link href="/#how-it-works">Cách hoạt động</Link></div>
    <div><h3>Cardora</h3><Link href="/#about">Về chúng mình</Link><Link href="/#faq">Câu hỏi thường gặp</Link><Link href="/templates">Trải nghiệm bản demo</Link></div>
    <div className="footer-note"><Heart size={22} strokeWidth={1} /><p>Được chăm chút cho<br />những ngày hạnh phúc.</p><span>Thiết kế tại Việt Nam</span></div>
  </div><div className="container footer-bottom"><span>© {new Date().getUTCFullYear()} Cardora</span><span>{process.env.NODE_ENV === "production" ? "Thanh toán an toàn qua payOS" : "Bản trải nghiệm · Thanh toán chỉ dành cho kiểm thử"}</span><span>Được viết bằng yêu thương ♡</span></div></footer>;
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const marketing = !path.startsWith("/editor/");
  return <div className={`storefront${marketing ? " marketing" : ""}`}><SiteHeader />{marketing && <MarketingReveal />}{children}<SiteFooter /></div>;
}
