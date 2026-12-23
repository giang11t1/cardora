import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { PageSkeleton } from "@/components/PageSkeleton";
export default function PartnerCustomersPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<PageSkeleton label="Đang tải khách hàng…" />}><PartnerContent searchParams={searchParams} section="customers" /></Suspense>;
}
