"use client";

import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock3, UserRound } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { partnerStatusLabels, type Partner, type PartnerRole } from "@/lib/partner";
import { PartnerOnboardingIntro, PartnerOnboardingSteps } from "./PartnerOnboarding";

export function PartnerWorkspace({ organizations }: { organizations: { partner: Partner; role: PartnerRole }[] }) {
  const { t, locale } = useAppLocale();
  return <main id="main-content" className="partner-page partner-onboarding" lang={locale}>
    <div className="partner-onboarding-layout">
      <PartnerOnboardingIntro />
      <div className="partner-onboarding-content">
        <div className="partner-organizations">{organizations.map(({ partner }) => {
          const Icon = partner.status === "active" ? CheckCircle2 : partner.status === "pending" ? Clock3 : AlertCircle;
          return <section className="partner-onboarding-status" id={`partner-${partner.id}`} key={partner.id}>
            <span className={`partner-onboarding-status-icon is-${partner.status}`}><Icon size={28} aria-hidden="true" /></span>
            <span className={`partner-status partner-status-${partner.status}`}>{t(partnerStatusLabels[partner.status])}</span>
            <h2>{partner.studio_name}</h2>
            <div className="partner-onboarding-feedback" role="status">
              <h3>{t(partner.status === "active" ? "Studio đã được phê duyệt" : partner.status === "pending" ? "Đơn đăng ký đang chờ phê duyệt" : partner.status === "rejected" ? "Đơn đăng ký chưa được chấp thuận" : "Quyền đối tác đã bị tạm ngưng")}</h3>
              <p>{t(partner.status === "active" ? "Studio đã được phê duyệt. Không gian đối tác đã sẵn sàng." : partner.status === "pending" ? "Cardora sẽ kiểm tra thông tin Studio. Bạn không cần gửi lại đơn."
                : partner.status === "rejected" ? "Liên hệ Cardora để được hướng dẫn về đơn đăng ký."
                  : "Studio hiện không thể sử dụng quyền đối tác. Liên hệ Cardora để được hỗ trợ.")}</p>
              {(partner.rejection_reason || partner.suspension_reason) && <p>{t("Lý do")}: {partner.rejection_reason ?? partner.suspension_reason}</p>}
            </div>
            {partner.status === "active" && <Link className="partner-onboarding-submit" href="/partner">{t("Quay lại không gian đối tác")}</Link>}
            <p className="partner-onboarding-personal">{t("Tài khoản và thiệp cá nhân của bạn vẫn được giữ nguyên.")}</p>
          </section>;
        })}</div>
        <PartnerOnboardingSteps current={organizations.some(({ partner }) => partner.status === "active") ? "earning" : "approval"} />
        <nav className="partner-onboarding-links partner-nav" aria-label={t("Điều hướng đối tác")}>
          <Link href="/tai-khoan"><UserRound size={18} aria-hidden="true" />{t("Tài khoản cá nhân")}</Link>
          <Link href="/thiep-cua-toi">{t("Thiệp của tôi")}</Link>
        </nav>
      </div>
    </div>
  </main>;
}
