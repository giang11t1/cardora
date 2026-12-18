"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseConfig } from "@/lib/supabase/config";
import { useAdminAccess } from "./useAdminAccess";
import { visibleAccountNavigation } from "./account-navigation";
import { useAppLocale } from "@/components/i18n/LocaleProvider";

export function UserAvatar({ name, url, initials, className = "account-avatar" }: { name: string; url: unknown; initials?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = typeof url === "string" && /^https:\/\//i.test(url) ? url : null;
  const initial = initials || Array.from(name)[0]?.toLocaleUpperCase("vi") || "T";
  return <span className={className} aria-hidden="true">{src && !failed
    // eslint-disable-next-line @next/next/no-img-element -- Provider hosts are dynamic.
    ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : initial}</span>;
}

export type AccountState = { status: "loading" } | { status: "guest" } | { status: "error" } | { status: "user"; user: User };

/** Tracks the browser Supabase session; shared by the site header and the editor account menu. */
export function useAccountSession() {
  const [state, setState] = useState<AccountState>(() => ({ status: supabaseConfig() ? "loading" : "guest" }));
  useEffect(() => {
    const client = browserSupabase();
    if (!client) return;
    let active = true;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (active) setState(session ? { status: "user", user: session.user } : { status: "guest" });
    });
    void client.auth.getUser().then(({ data, error: authError }) => {
      if (active) setState(data.user ? { status: "user", user: data.user } : { status: authError && authError.name !== "AuthSessionMissingError" ? "error" : "guest" });
    }).catch(() => { if (active) setState({ status: "error" }); });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  return state;
}

export function accountProfile(user: User) {
  const metadata = user.user_metadata;
  const name = [metadata?.display_name, metadata?.full_name, metadata?.name]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim()
    || user.email?.split("@")[0]?.trim() || "Tài khoản";
  const avatarUrl: unknown = metadata?.avatar_url || metadata?.picture;
  return { name, email: user.email, avatarUrl };
}

export function accountInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = (words.length > 1 ? [words[0], words.at(-1)!] : words).map((word) => Array.from(word)[0] ?? "");
  return letters.join("").toLocaleUpperCase("vi") || "T";
}

/** Returns a user-facing error message, or null when the session was cleared. */
export async function signOutAccount(): Promise<string | null> {
  const client = browserSupabase();
  if (!client) return "Dịch vụ tài khoản chưa được cấu hình.";
  try {
    const { error } = await client.auth.signOut();
    return error ? "Không thể đăng xuất. Hãy thử lại." : null;
  } catch { return "Không thể kết nối dịch vụ tài khoản. Hãy thử lại."; }
}

export function AccountNav({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const { t } = useAppLocale();
  const state = useAccountSession();
  const isAdmin = useAdminAccess(state.status === "user" ? state.user.id : null);
  const [error, setError] = useState("");
  const router = useRouter();
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [path]);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
        event.stopPropagation();
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeEscape); };
  }, []);
  async function signOut() {
    setError("");
    const failure = await signOutAccount();
    if (failure) { setError(failure); return; }
    onNavigate?.(); router.replace("/"); router.refresh();
  }
  if (state.status === "loading") return <span className="account-nav-status" role="status">{t("Đang tải tài khoản…")}</span>;
  if (state.status === "error") return <span className="account-nav-status" role="alert">{t("Không tải được tài khoản. Hãy tải lại trang.")}</span>;
  if (state.status === "guest") return <div className={`account-nav${mobile ? " account-nav-mobile account-nav-guest-mobile" : ""}`}><Link className="account-login" href="/dang-nhap" onClick={onNavigate}><UserRound size={17} aria-hidden="true" />{t("Đăng nhập")}</Link><Link className="account-register" href="/dang-ky" onClick={onNavigate}>{t("Đăng ký")}</Link></div>;
  const { name, avatarUrl } = accountProfile(state.user);
  const avatar = <UserAvatar key={typeof avatarUrl === "string" ? avatarUrl : ""} name={name} url={avatarUrl} />;
  const identity = <div className="account-identity">{avatar}<div><strong>{name}</strong>{state.user.email && <span>{state.user.email}</span>}</div></div>;
  const closeMenu = () => { if (menu.current) menu.current.open = false; onNavigate?.(); };
  const items = <><div className="account-menu-links">{visibleAccountNavigation(isAdmin).map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={closeMenu}><Icon size={18} aria-hidden="true" />{t(label)}</Link>)}</div><div className="account-menu-exit"><button type="button" onClick={signOut}><LogOut size={18} aria-hidden="true" />{t("Đăng xuất")}</button>{error && <span role="alert">{t(error)}</span>}</div></>;
  return mobile ? <div className="account-nav account-nav-mobile account-nav-user-mobile">{identity}{items}</div>
    : <details className="account-menu" ref={menu}><summary aria-label={`${t("Tài khoản")} ${name}`}>{avatar}<span className="account-trigger-name">{name}</span><ChevronDown size={16} aria-hidden="true" /></summary><div className="account-menu-panel">{identity}{items}</div></details>;
}
