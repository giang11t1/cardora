import { redirect } from "next/navigation";
import { connection } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerSession, readPartnerOrganizations } from "@/lib/partner-authorization";
import { PartnerRegistration } from "@/components/partner/PartnerRegistration";
import { T } from "@/components/i18n/LocaleProvider";
import { Suspense } from "react";

async function PartnerRegistrationContent() {
  await connection();
  const session = await authorizePartnerSession(await serverSupabase());
  if (session.status === "unauthenticated") redirect("/dang-nhap?next=%2Fpartner%2Fregister");
  if (session.status !== "authorized") return <p role="alert"><T text="Dịch vụ đối tác không khả dụng. Hãy thử lại." /></p>;
  const organizations = await readPartnerOrganizations(session);
  if (!organizations) return <main id="main-content" className="partner-page" role="alert"><T text="Không tải được đơn đối tác. Hãy kiểm tra cấu hình và thử lại." /></main>;
  if (organizations.some((item) => item.partner.created_by === session.user.id)) redirect("/partner");
  return <PartnerRegistration email={session.user.email ?? ""} />;
}
export default function PartnerRegistrationPage() {
  return <Suspense fallback={<main id="main-content" className="partner-page" role="status"><T text="Đang kiểm tra đối tác…" /></main>}><PartnerRegistrationContent /></Suspense>;
}
