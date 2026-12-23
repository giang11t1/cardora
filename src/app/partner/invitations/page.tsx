import { Suspense } from "react";
import { PartnerContent, type PartnerPageSearch } from "../partner-content";
import { T } from "@/components/i18n/LocaleProvider";
export default function PartnerInvitationsPage({ searchParams }: { searchParams: PartnerPageSearch }) {
  return <Suspense fallback={<p role="status"><T text="Đang tải thiệp…" /></p>}><PartnerContent searchParams={searchParams} section="invitations" /></Suspense>;
}
