"use client";

import { CircleDollarSign, ClipboardList, Clock3, HeartHandshake } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";

export function PartnerOnboardingIntro() {
  const { t } = useAppLocale();
  return <aside className="partner-onboarding-intro">
    <div className="partner-onboarding-brand"><HeartHandshake size={23} aria-hidden="true" /> Cardora Partner</div>
    <h1>{t("Đồng hành cùng Cardora trong mỗi ngày vui")}</h1>
    <p>{t("Một không gian dành cho Studio và đối tác, từ lời giới thiệu đầu tiên đến những tấm thiệp được gửi đi.")}</p>
    <div className="partner-onboarding-benefits">
      {([
        [CircleDollarSign, "Nhận hoa hồng", "Theo dõi hoa hồng từ các giao dịch đủ điều kiện."],
        [ClipboardList, "Quản lý thiệp và khách hàng", "Tạo thiệp và theo dõi khách hàng trong cùng một nơi."],
        [Clock3, "Yêu cầu rút tiền", "Cardora sẽ phản hồi yêu cầu rút tiền trong vòng 48 giờ."],
      ] as const).map(([Icon, title, description]) => <div key={title}>
        <span><Icon size={20} aria-hidden="true" /></span><div><h2>{t(title)}</h2><p>{t(description)}</p></div>
      </div>)}
    </div>
  </aside>;
}

export function PartnerOnboardingSteps({ current }: { current: "register" | "approval" | "earning" }) {
  const { t } = useAppLocale();
  const steps = [["register", "Đăng ký"], ["approval", "Xét duyệt"], ["earning", "Bắt đầu nhận hoa hồng"]] as const;
  return <section className="partner-onboarding-steps" aria-label={t("Các bước trở thành đối tác")}>
    <h2>{t("Bắt đầu cùng Cardora")}</h2>
    <ol>{steps.map(([key, label], index) => <li key={key} aria-current={current === key ? "step" : undefined}>
      <span>{index + 1}</span><strong>{t(label)}</strong>
    </li>)}</ol>
  </section>;
}
