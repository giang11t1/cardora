import { redirect } from "next/navigation";
import { connection } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerSession, readPartnerOrganizations, authorizePartnerOwner, type ActivePartnerAuthorization } from "@/lib/partner-authorization";
import { PartnerWorkspace } from "@/components/partner/PartnerWorkspace";
import { T } from "@/components/i18n/LocaleProvider";
import { PartnerDashboard } from "@/components/partner/PartnerDashboard";
import { readPartnerCommissionData, type CommissionData } from "@/lib/partner-commissions";
import { configuredPublicBaseUrl } from "@/lib/partner-referral";
import { readPartnerWithdrawalData, type WithdrawalData } from "@/lib/partner-withdrawals";
import { readPartnerInventory } from "@/lib/partner-inventory";
import type { PartnerCounts } from "@/lib/partner-customers";

export type PartnerPageSearch = Promise<{ [key: string]: string | string[] | undefined }>;
export async function PartnerContent({ searchParams, settings = false, section = "overview" }: { searchParams?: PartnerPageSearch; settings?: boolean; section?: "overview" | "customers" | "invitations" | "commissions" | "withdrawals" }) {
  await connection();
  const session = await authorizePartnerSession(await serverSupabase());
  if (session.status === "unauthenticated") redirect("/dang-nhap?next=%2Fpartner");
  if (session.status !== "authorized") return <p role="alert"><T text="Dịch vụ đối tác không khả dụng. Hãy thử lại." /></p>;
  const organizations = await readPartnerOrganizations(session);
  if (!organizations) return <main id="main-content" className="partner-page" role="alert"><T text="Không tải được đơn đối tác. Hãy kiểm tra cấu hình và thử lại." /></main>;
  if (!organizations.length) redirect("/partner/register");
  const owned = organizations.filter(({ partner, role }) => role === "owner" && partner.created_by === session.user.id);
  const requested = (await searchParams)?.partner;
  const access: ActivePartnerAuthorization = requested === undefined || typeof requested === "string"
    ? await authorizePartnerOwner(session.client, requested) : { status: "forbidden" };
  if (access.status === "inactive") return <PartnerWorkspace organizations={owned} />;
  if (access.status !== "authorized") return <main id="main-content" className="partner-page" role="alert">
    <T text={access.status === "unavailable" ? "Dịch vụ đối tác không khả dụng. Hãy thử lại."
      : owned.length !== 1 ? "Không xác định được tài khoản chủ đối tác duy nhất. Liên hệ Cardora để được hỗ trợ."
        : "Không có quyền truy cập Studio này."} />
    <p><a href="/partner"><T text="Quay lại không gian đối tác" /></a></p>
    <p><a href="/tai-khoan"><T text="Tài khoản cá nhân" /></a></p>
  </main>;
  let counts: PartnerCounts | undefined;
  let commissionData: CommissionData | undefined;
  let withdrawalData: WithdrawalData | undefined;
  let referralUrl: string | undefined;
  if (!settings && section === "overview") {
    try { counts = (await readPartnerInventory(access.client, access.partner.id)).counts; }
    catch {
      return <main className="partner-page" id="main-content" role="alert"><T text="Không tải được dữ liệu đối tác. Hãy thử lại." /></main>;
    }
    try { referralUrl = new URL(`/?ref=${encodeURIComponent(access.partner.referral_code)}`, configuredPublicBaseUrl()).toString(); }
    catch { console.error("[partner dashboard] public URL unavailable"); }
  }
  if (!settings && (section === "overview" || section === "commissions")) {
    try { commissionData = await readPartnerCommissionData(access.client, access.partner.id); }
    catch { console.error("[partner dashboard] commissions unavailable"); }
  }
  if (settings || section === "overview" || section === "commissions" || section === "withdrawals") {
    try { withdrawalData = await readPartnerWithdrawalData(access.client, access.partner.id); }
    catch { console.error("[partner dashboard] withdrawals unavailable"); }
  }
  return <PartnerDashboard key={`${access.partner.id}-${settings}-${section}`} partner={access.partner} settings={settings} section={section} ownerId={session.user.id}
    counts={counts} commissionData={commissionData} withdrawalData={withdrawalData} referralUrl={referralUrl} />;
}
