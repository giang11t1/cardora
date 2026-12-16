import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { requireUser } from "@/lib/supabase/require-user";
import { PaymentTest } from "./payment-test";

async function AuthenticatedPaymentTest() {
  await requireUser("/payment-test");
  return <PaymentTest />;
}

export default function PaymentTestPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <SiteShell><Suspense fallback={<main id="main-content" className="account-page" role="status">Đang tải…</main>}><AuthenticatedPaymentTest /></Suspense></SiteShell>;
}
