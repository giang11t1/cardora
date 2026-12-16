import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { AuthForm } from "@/components/auth/AuthForm";

async function LoginForm({ searchParams }: { searchParams: Promise<{ auth_error?: string; next?: string }> }) {
  const params = await searchParams;
  return <AuthForm mode="login" linkError={params.auth_error === "link"} configError={params.auth_error === "config"} oauthError={params.auth_error === "oauth"} next={params.next} />;
}

export default function LoginPage({ searchParams }: { searchParams: Promise<{ auth_error?: string; next?: string }> }) {
  return <SiteShell><Suspense fallback={<main id="main-content" className="account-page" role="status">Đang mở trang đăng nhập…</main>}><LoginForm searchParams={searchParams} /></Suspense></SiteShell>;
}
