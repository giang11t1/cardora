import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { PageSkeleton } from "@/components/PageSkeleton";

export default function PartnerCommissionsPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<PageSkeleton label="Đang tải hoa hồng…" />}><PartnerContent searchParams={searchParams} section="commissions" /></Suspense>;
}
