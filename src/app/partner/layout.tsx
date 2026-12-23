import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { SiteShell } from "@/components/site-shell";
import { T } from "@/components/i18n/LocaleProvider";
import { PageSkeleton } from "@/components/PageSkeleton";
import { partnerPageSession } from "@/lib/partner-page-session";
import "./partner.css";

export const metadata: Metadata = { title: "Cardora Partner", robots: { index: false, follow: false } };
async function ProtectedPartnerLayout({ children }: { children: ReactNode }) {
  await connection();
  const session = await partnerPageSession();
  if (session.status === "unauthenticated") redirect("/dang-nhap?next=%2Fpartner");
  if (session.status !== "authorized") return <main id="main-content" className="partner-page" role="alert"><T text="Dịch vụ đối tác không khả dụng. Hãy thử lại." /></main>;
  return children;
}
export default function PartnerLayout({ children }: { children: ReactNode }) {
  return <SiteShell><Suspense fallback={<PageSkeleton label="Đang kiểm tra đối tác…" />}>
    <ProtectedPartnerLayout>{children}</ProtectedPartnerLayout>
  </Suspense></SiteShell>;
}
