import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { PageSkeleton } from "@/components/PageSkeleton";
export default function PartnerInvitationsPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<PageSkeleton label="Đang tải thiệp…" />}><PartnerContent searchParams={searchParams} section="invitations" /></Suspense>;
}
