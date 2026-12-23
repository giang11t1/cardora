"use client";

import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { partnerRegistrationSchema, partnerSchema } from "@/lib/partner";
import { PartnerOnboardingIntro, PartnerOnboardingSteps } from "./PartnerOnboarding";

const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

export function PartnerRegistration({ email }: { email: string }) {
  const { t, locale } = useAppLocale();
  const hydrated = useSyncExternalStore(subscribeHydration, clientHydrated, serverHydrated);
  const router = useRouter();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || submitted) return;
    const form = new FormData(event.currentTarget);
    const parsed = partnerRegistrationSchema.safeParse({
      studioName: form.get("studioName"), contactName: form.get("contactName"), email: form.get("email"),
      phone: form.get("phone"), website: form.get("website"), acceptTerms: form.get("acceptTerms") === "on",
    });
    if (!parsed.success) { setError("Kiểm tra thông tin đối tác và chấp nhận điều khoản."); return; }
    inFlight.current = true; setBusy(true); setError("");
    try {
      const response = await fetch("/api/partner/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      const raw: unknown = await response.json();
      if (!response.ok) {
        if (response.status === 401) { router.push("/dang-nhap?next=%2Fpartner%2Fregister"); return; }
        const message = raw && typeof raw === "object" && "error" in raw && typeof raw.error === "string" ? raw.error : "Không xác nhận được đơn đăng ký. Hãy thử lại; đơn hiện có sẽ được giữ nguyên.";
        throw new Error(message);
      }
      const result = raw && typeof raw === "object" && "partner" in raw ? partnerSchema.safeParse(raw.partner) : null;
      if (!result?.success) throw new Error("Không xác nhận được đơn đăng ký. Hãy thử lại; đơn hiện có sẽ được giữ nguyên.");
      setSubmitted(true);
      router.replace("/partner"); router.refresh();
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError)
        ? failure.message : "Không xác nhận được đơn đăng ký. Hãy thử lại; đơn hiện có sẽ được giữ nguyên.");
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <main id="main-content" className="partner-page partner-onboarding" lang={locale}>
    <div className="partner-onboarding-layout">
      <PartnerOnboardingIntro />
      <div className="partner-onboarding-content">
        <header className="partner-onboarding-heading"><h2>{t("Đăng ký đối tác Studio")}</h2><p>{t("Dành cho Studio ảnh cưới, đơn vị tổ chức cưới và đối tác giới thiệu.")}</p></header>
        {submitted ? <div className="partner-onboarding-feedback" role="status"><h3>{t("Đơn đăng ký đang chờ phê duyệt")}</h3><p>{t("Cardora sẽ kiểm tra thông tin Studio. Bạn không cần gửi lại đơn.")}</p></div> :
      <form className="partner-form partner-onboarding-form" method="post" onSubmit={submit} aria-busy={busy || !hydrated}>
        <fieldset disabled={busy || !hydrated}>
          <legend>{t("Thông tin Studio")}</legend>
          <p className="partner-required-note">{t("Các trường có dấu * là bắt buộc.")}</p>
          <div className="partner-form-grid">
            <label><span>{t("Tên Studio hoặc doanh nghiệp")} <b aria-hidden="true">*</b></span><input name="studioName" required minLength={2} maxLength={160} autoComplete="organization" /></label>
            <label><span>{t("Người liên hệ")} <b aria-hidden="true">*</b></span><input name="contactName" required minLength={2} maxLength={120} autoComplete="name" /></label>
            <label><span>{t("Email liên hệ")} <b aria-hidden="true">*</b></span><input name="email" type="email" required maxLength={254} defaultValue={email} autoComplete="email" /></label>
            <label><span>{t("Số điện thoại")} <b aria-hidden="true">*</b></span><input name="phone" type="tel" required minLength={6} maxLength={32} autoComplete="tel" /></label>
            <label className="partner-form-wide">{t("Website hoặc liên kết mạng xã hội (không bắt buộc)")}<input name="website" type="url" maxLength={2048} placeholder="https://" /></label>
          </div>
          <details className="partner-terms"><summary>{t("Điều khoản đăng ký đối tác")}</summary>
            <p>{t("Bạn xác nhận có quyền đại diện Studio và cung cấp thông tin liên hệ chính xác để Cardora xét duyệt.")}</p>
            <p>{t("Đăng ký không cấp quyền truy cập dữ liệu khách hàng. Việc sử dụng dữ liệu khách hàng cần được cho phép riêng.")}</p>
            <p>{t("Cardora có thể từ chối hoặc tạm ngưng quyền đối tác. Hoa hồng và chi trả cần thỏa thuận riêng trước khi triển khai.")}</p>
          </details>
          <label className="partner-accept"><input name="acceptTerms" type="checkbox" required />{t("Tôi đồng ý với điều khoản đăng ký đối tác.")}</label>
        </fieldset>
        {error && <p role="alert" className="partner-error">{t(error)}</p>}
        <button type="submit" className="partner-onboarding-submit" disabled={busy || !hydrated}>{t(!hydrated ? "Đang tải biểu mẫu…" : busy ? "Đang gửi đơn đăng ký…" : "Gửi đơn đăng ký")}<ArrowRight size={18} aria-hidden="true" /></button>
        <p className="partner-onboarding-personal">{t("Tài khoản và thiệp cá nhân của bạn vẫn được giữ nguyên.")}</p>
      </form>}
        <PartnerOnboardingSteps current={submitted ? "approval" : "register"} />
      </div>
    </div>
  </main>;
}
