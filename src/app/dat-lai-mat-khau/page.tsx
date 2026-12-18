import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { AuthForm } from "@/components/auth/AuthForm";
import { requireUser } from "@/lib/supabase/require-user";
import { T } from "@/components/i18n/LocaleProvider";

async function ResetForm() {
  await requireUser("/dat-lai-mat-khau");
  return <AuthForm mode="reset" />;
}
export default function ResetPasswordPage() {
  return <SiteShell><Suspense fallback={<main id="main-content" className="account-page" role="status"><T text="Đang kiểm tra liên kết…" /></main>}><ResetForm /></Suspense></SiteShell>;
}
