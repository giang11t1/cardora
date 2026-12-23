import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { PageSkeleton } from "@/components/PageSkeleton";

export default function PartnerWithdrawalsPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<PageSkeleton label="Đang tải rút tiền…" />}><PartnerContent searchParams={searchParams} section="withdrawals" /></Suspense>;
}
