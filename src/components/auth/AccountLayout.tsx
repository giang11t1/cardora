"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { accountProfile, signOutAccount, useAccountSession, UserAvatar } from "./AccountNav";
import { visibleAccountNavigation } from "./account-navigation";
import { useAdminAccess } from "./useAdminAccess";
import { useAppLocale } from "@/components/i18n/LocaleProvider";

export function AccountSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useAppLocale();
  const session = useAccountSession();
  const isAdmin = useAdminAccess(session.status === "user" ? session.user.id : null);
  const pathname = usePathname();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const profile = session.status === "user" ? accountProfile(session.user) : null;
  return <div className="account-sidebar-inner">
    {profile ? <div className="account-sidebar-profile"><UserAvatar name={profile.name} url={profile.avatarUrl} /><div><strong>{profile.name}</strong><span title={profile.email}>{profile.email}</span></div></div> : <p role={session.status === "error" ? "alert" : "status"}>{t(session.status === "error" ? "Không tải được tài khoản." : "Đang tải tài khoản…")}</p>}
    <nav aria-label={t("Điều hướng tài khoản")} className="account-sidebar-links">
      {visibleAccountNavigation(isAdmin).map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={onNavigate} aria-current={pathname === href || (href === "/thiep-cua-toi" && pathname.startsWith(`${href}/`)) ? "page" : undefined}><Icon size={18} aria-hidden="true" />{t(label)}</Link>)}
    </nav>
    <div className="account-sidebar-exit"><button type="button" disabled={busy} onClick={async () => {
      if (busy) return;
      setBusy(true); setError("");
      const failure = await signOutAccount();
      if (failure) { setError(failure); setBusy(false); return; }
      onNavigate?.(); router.replace("/"); router.refresh();
    }}><LogOut size={18} aria-hidden="true" />{t(busy ? "Đang đăng xuất…" : "Đăng xuất")}</button>{error && <p role="alert">{t(error)}</p>}</div>
  </div>;
}

export function AccountLayout({ children }: { children: ReactNode }) {
  const { t } = useAppLocale();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const element = drawer.current;
    const previousOverflow = document.body.style.overflow;
    const closeOnNavigation = () => setOpen(false);
    const closeOnDesktop = (event: MediaQueryListEvent) => { if (event.matches) setOpen(false); };
    const desktop = window.matchMedia("(min-width: 1001px)");
    document.body.style.overflow = "hidden";
    element?.showModal();
    window.addEventListener("popstate", closeOnNavigation);
    desktop.addEventListener("change", closeOnDesktop);
    return () => { if (element?.open) element.close(); document.body.style.overflow = previousOverflow; window.removeEventListener("popstate", closeOnNavigation); desktop.removeEventListener("change", closeOnDesktop); };
  }, [open]);
  return <div className="account-workspace"><div className="account-layout" key={pathname}>
    <aside className="account-sidebar"><AccountSidebar /></aside>
    <div className="account-layout-content">
      <button ref={trigger} type="button" className="account-drawer-trigger" onClick={() => setOpen(true)} aria-expanded={open} aria-haspopup="dialog"><Menu size={18} /> {t("Menu tài khoản")}</button>
      {children}
    </div>
    {open && <dialog ref={drawer} className="account-drawer" aria-label={t("Menu tài khoản")} onCancel={(event) => { event.preventDefault(); setOpen(false); trigger.current?.focus(); }} onClick={(event) => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX > rect.right || event.clientX < rect.left || event.clientY < rect.top || event.clientY > rect.bottom) { setOpen(false); trigger.current?.focus(); } } }}>
      <button type="button" className="account-drawer-close" aria-label={t("Đóng menu tài khoản")} onClick={() => { setOpen(false); trigger.current?.focus(); }}><X size={20} /></button>
      <AccountSidebar onNavigate={() => setOpen(false)} />
    </dialog>}
  </div></div>;
}
