import { redirect } from "next/navigation";
import Link from "next/link";
import { connection } from "next/server";
import { partnerPageSession, partnerPageOrganizations } from "@/lib/partner-page-session";
import { partnerOwnerFromOrganizations, type ActivePartnerAuthorization } from "@/lib/partner-authorization";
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
  const session = await partnerPageSession();
  if (session.status === "unauthenticated") redirect("/dang-nhap?next=%2Fpartner");
  if (session.status !== "authorized") return <p role="alert"><T text="Dịch vụ đối tác không khả dụng. Hãy thử lại." /></p>;
  const organizations = await partnerPageOrganizations(session);
  if (!organizations) return <main id="main-content" className="partner-page" role="alert"><T text="Không tải được đơn đối tác. Hãy kiểm tra cấu hình và thử lại." /></main>;
  if (!organizations.length) redirect("/partner/register");
  const owned = organizations.filter(({ partner, role }) => role === "owner" && partner.created_by === session.user.id);
  const requested = (await searchParams)?.partner;
  const access: ActivePartnerAuthorization = requested === undefined || typeof requested === "string"
    ? partnerOwnerFromOrganizations(session, organizations, requested) : { status: "forbidden" };
  if (access.status === "inactive") return <PartnerWorkspace organizations={owned} />;
  if (access.status !== "authorized") return <main id="main-content" className="partner-page" role="alert">
    <T text={access.status === "unavailable" ? "Dịch vụ đối tác không khả dụng. Hãy thử lại."
      : owned.length !== 1 ? "Không xác định được tài khoản chủ đối tác duy nhất. Liên hệ Cardora để được hỗ trợ."
        : "Không có quyền truy cập Studio này."} />
    <p><Link href="/partner"><T text="Quay lại không gian đối tác" /></Link></p>
    <p><Link href="/tai-khoan"><T text="Tài khoản cá nhân" /></Link></p>
  </main>;
  let commissionData: CommissionData | undefined;
  let withdrawalData: WithdrawalData | undefined;
  let referralUrl: string | undefined;
  const [inventory, commissions, withdrawals] = await Promise.allSettled([
    !settings && section === "overview" ? readPartnerInventory(access.client, access.partner.id) : Promise.resolve(undefined),
    !settings && (section === "overview" || section === "commissions") ? readPartnerCommissionData(access.client, access.partner.id) : Promise.resolve(undefined),
    settings || section === "overview" || section === "commissions" || section === "withdrawals" ? readPartnerWithdrawalData(access.client, access.partner.id) : Promise.resolve(undefined),
  ]);
  if (inventory.status === "rejected") return <main className="partner-page" id="main-content" role="alert"><T text="Không tải được dữ liệu đối tác. Hãy thử lại." /></main>;
  const counts: PartnerCounts | undefined = inventory.value?.counts;
  if (commissions.status === "fulfilled") commissionData = commissions.value;
  else console.error("[partner dashboard] commissions unavailable");
  if (withdrawals.status === "fulfilled") withdrawalData = withdrawals.value;
  else console.error("[partner dashboard] withdrawals unavailable");
  if (!settings && section === "overview") {
    try { referralUrl = new URL(`/?ref=${encodeURIComponent(access.partner.referral_code)}`, configuredPublicBaseUrl()).toString(); }
    catch { console.error("[partner dashboard] public URL unavailable"); }
  }
  return <PartnerDashboard key={`${access.partner.id}-${settings}-${section}`} partner={access.partner} settings={settings} section={section} ownerId={session.user.id}
    counts={counts} commissionData={commissionData} withdrawalData={withdrawalData} referralUrl={referralUrl} />;
}
