import { SiteShell } from "@/components/site-shell";
import { AuthForm } from "@/components/auth/AuthForm";
import { T } from "@/components/i18n/LocaleProvider";

async function RegisterForm({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  return <AuthForm mode="register" next={params.next} />;
}

export default function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <SiteShell><Suspense fallback={<main id="main-content" className="account-page" role="status"><T text="Đang mở trang đăng ký…" /></main>}><RegisterForm searchParams={searchParams} /></Suspense></SiteShell>;
}
import { Suspense } from "react";
