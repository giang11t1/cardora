"use client";

import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Building2, ChevronDown, House, LayoutTemplate, LogIn, LogOut, Mail, ReceiptText, UserRound } from "lucide-react";
import { accountInitials, accountProfile, signOutAccount, useAccountSession, UserAvatar } from "./AccountNav";
import { useAdminAccess } from "./useAdminAccess";
import { useAppLocale } from "@/components/i18n/LocaleProvider";

const links = [
  { href: "/tai-khoan", label: "Tài khoản của tôi", icon: UserRound },
  { href: "/thiep-cua-toi", label: "Thiệp của tôi", icon: Mail },
  { href: "/lich-su-thanh-toan", label: "Lịch sử thanh toán", icon: ReceiptText },
  { href: "/partner", label: "Đối tác Studio", icon: Building2 },
  { href: "/templates", label: "Kho mẫu thiệp", icon: LayoutTemplate },
  { href: "/", label: "Về trang chủ", icon: House },
] as const;

const modified = (event: MouseEvent) => event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/**
 * Compact account control for the editor header. The panel is portalled to <body> with fixed
 * positioning so the overflow-hidden editor shell and preview iframe can never clip it.
 * `beforeNavigate` lets the editor preserve its draft, confirm data loss and pause music first.
 */
export function EditorAccountMenu({ returnTo, beforeNavigate }: { returnTo: string; beforeNavigate: () => boolean }) {
  const { t } = useAppLocale();
  const state = useAccountSession();
  const isAdmin = useAdminAccess(state.status === "user" ? state.user.id : null);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const bounds = trigger.current?.getBoundingClientRect();
      if (bounds) setPosition({ top: Math.round(bounds.bottom + 8), right: Math.max(8, Math.round(window.innerWidth - bounds.right)) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  const shown = open && position !== null;
  useEffect(() => {
    if (shown) panel.current?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
  }, [shown]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) => target instanceof Node && (!!panel.current?.contains(target) || !!trigger.current?.contains(target));
    const outside = (event: PointerEvent) => { if (!inside(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    const focusOut = (event: FocusEvent) => { if (event.relatedTarget && !inside(event.relatedTarget)) setOpen(false); };
    // Clicks inside the same-origin preview iframe never reach this document; they blur the window instead.
    const blur = () => window.setTimeout(() => { if (document.activeElement instanceof HTMLIFrameElement) setOpen(false); }, 0);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    document.addEventListener("focusout", focusOut);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("focusout", focusOut);
      window.removeEventListener("blur", blur);
    };
  }, [open]);

  const guard = (event: MouseEvent) => {
    if (modified(event)) return;
    if (!beforeNavigate()) { event.preventDefault(); return; }
    setOpen(false);
  };

  if (state.status === "loading") return <span className="editor-account-loading" role="status" aria-label="Đang tải tài khoản" />;
  if (state.status !== "user") {
    return <Link className="editor-login-button" href={`/dang-nhap?${new URLSearchParams({ next: returnTo })}`} onClick={guard} title={state.status === "error" ? "Không tải được tài khoản. Hãy đăng nhập lại." : undefined}>
      <LogIn size={16} aria-hidden="true" /><span>Đăng nhập</span>
    </Link>;
  }

  const { name, email, avatarUrl } = accountProfile(state.user);
  const initials = accountInitials(name);
  const avatarKey = typeof avatarUrl === "string" ? avatarUrl : "";
  const signOut = async () => {
    if (busy || !beforeNavigate()) return;
    setBusy(true);
    setError("");
    const failure = await signOutAccount();
    setBusy(false);
    if (failure) { setError(failure); return; }
    setOpen(false);
    router.replace("/");
    router.refresh();
  };

  return <div className="editor-account">
    <button ref={trigger} type="button" className="editor-account-trigger" aria-expanded={open} aria-controls={open ? panelId : undefined} aria-label={`Tài khoản ${name}`} onClick={() => setOpen((value) => !value)}>
      <UserAvatar key={avatarKey} className="account-avatar editor-account-avatar" name={name} url={avatarUrl} initials={initials} />
      <ChevronDown size={14} aria-hidden="true" />
    </button>
    {shown && position && createPortal(<div ref={panel} id={panelId} className="editor-account-panel" role="region" aria-label="Menu tài khoản" style={{ "--editor-account-top": `${position.top}px`, "--editor-account-right": `${position.right}px` } as CSSProperties}>
      <div className="account-identity">
        <UserAvatar key={avatarKey} name={name} url={avatarUrl} initials={initials} />
        <div><strong>{name}</strong>{email && <span>{email}</span>}</div>
      </div>
      <nav className="editor-account-links" aria-label="Tài khoản">
        {links.map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={guard}><Icon size={17} aria-hidden="true" />{t(label)}</Link>)}
        {isAdmin && <Link href="/admin" onClick={guard}><UserRound size={17} aria-hidden="true" />Trang quản trị</Link>}
      </nav>
      <div className="editor-account-exit">
        <button type="button" onClick={() => void signOut()} disabled={busy}><LogOut size={17} aria-hidden="true" />{busy ? "Đang đăng xuất…" : "Đăng xuất"}</button>
        {error && <span role="alert">{error}</span>}
      </div>
    </div>, document.body)}
  </div>;
}
