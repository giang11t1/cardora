import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { PageSkeleton } from "@/components/PageSkeleton";

export default function PartnerSettingsPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<PageSkeleton label="Đang kiểm tra đối tác…" />}>
    <PartnerContent searchParams={searchParams} settings />
  </Suspense>;
}
