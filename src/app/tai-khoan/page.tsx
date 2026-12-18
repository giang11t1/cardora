import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { requireUser } from "@/lib/supabase/require-user";
import { AccountLayout } from "@/components/auth/AccountLayout";
import { T } from "@/components/i18n/LocaleProvider";

async function Account() {
  const user = await requireUser("/tai-khoan");
  return <AccountLayout><main id="main-content" className="account-page"><div className="account-card"><h1><T text="Thông tin tài khoản" /></h1><p><T text="Email đăng nhập" /></p><p className="account-email">{user.email}</p></div></main></AccountLayout>;
}
export default function AccountPage() {
  return <SiteShell><Suspense fallback={<main id="main-content" className="account-page" role="status"><T text="Đang tải tài khoản…" /></main>}><Account /></Suspense></SiteShell>;
}
