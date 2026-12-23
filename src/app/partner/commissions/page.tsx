import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { T } from "@/components/i18n/LocaleProvider";

export default function PartnerCommissionsPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<p role="status"><T text="Đang tải hoa hồng…" /></p>}><PartnerContent searchParams={searchParams} section="commissions" /></Suspense>;
}
