import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { PaymentHistory } from "@/components/payments/PaymentHistory";
import { requireUser } from "@/lib/supabase/require-user";
import { AccountLayout } from "@/components/auth/AccountLayout";

async function CustomerHistory() {
  await requireUser("/lich-su-thanh-toan");
  return <AccountLayout><PaymentHistory /></AccountLayout>;
}

export default function PaymentHistoryPage() {
  return <SiteShell><Suspense fallback={<main id="main-content" className="account-page" role="status">Đang tải lịch sử thanh toán…</main>}><CustomerHistory /></Suspense></SiteShell>;
}
