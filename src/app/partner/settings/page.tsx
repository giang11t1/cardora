import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { T } from "@/components/i18n/LocaleProvider";

export default function PartnerSettingsPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<main id="main-content" className="partner-page" role="status"><T text="Đang kiểm tra đối tác…" /></main>}>
    <PartnerContent searchParams={searchParams} settings />
  </Suspense>;
}
