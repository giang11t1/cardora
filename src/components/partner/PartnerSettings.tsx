"use client";

import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { partnerSchema, partnerSettingsSchema, type Partner } from "@/lib/partner";
import type { WithdrawalData } from "@/lib/partner-withdrawals";
import { PartnerBankAccount } from "./PartnerBankAccount";

const subscribe = () => () => {};
export function PartnerSettings({ partner, withdrawalData }: { partner: Partner; withdrawalData?: WithdrawalData }) {
  const { t } = useAppLocale();
  const router = useRouter();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const input = partnerSettingsSchema.safeParse({ partnerId: partner.id, studioName: form.get("studioName"),
      contactName: form.get("contactName"), email: form.get("email"), phone: form.get("phone"), website: form.get("website") });
    if (!input.success) { setError("Kiểm tra thông tin Studio trước khi lưu."); return; }
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/partner/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input.data) });
      const raw: unknown = await response.json();
      if (!response.ok) {
        if (response.status === 401) { router.push("/dang-nhap?next=%2Fpartner%2Fsettings"); return; }
        throw new Error(raw && typeof raw === "object" && "error" in raw && typeof raw.error === "string" ? raw.error : "Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại.");
      }
      const result = raw && typeof raw === "object" && "partner" in raw ? partnerSchema.safeParse(raw.partner) : null;
      if (!result?.success || result.data.id !== partner.id || result.data.status !== "active")
        throw new Error("Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại.");
      setNotice("Đã lưu thông tin Studio."); router.refresh();
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError)
        ? failure.message : "Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại.");
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <><section aria-labelledby="partner-settings-title">
    <h2 id="partner-settings-title">{t("Thông tin Studio")}</h2>
    <p>{t("Cập nhật thông tin liên hệ của đối tác.")}</p>
    <form className="partner-form partner-settings-form" method="post" onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy || !hydrated}>
        <div className="partner-form-grid">
          <label>{t("Tên Studio hoặc doanh nghiệp")}<input name="studioName" defaultValue={partner.studio_name} required minLength={2} maxLength={160} autoComplete="organization" /></label>
          <label>{t("Người liên hệ")}<input name="contactName" defaultValue={partner.contact_name} required minLength={2} maxLength={120} autoComplete="name" /></label>
          <label>{t("Email liên hệ")}<input name="email" type="email" defaultValue={partner.contact_email} required maxLength={254} autoComplete="email" /></label>
          <label>{t("Số điện thoại")}<input name="phone" type="tel" defaultValue={partner.contact_phone} required minLength={6} maxLength={32} autoComplete="tel" /></label>
          <label className="partner-form-wide">{t("Website hoặc liên kết mạng xã hội (không bắt buộc)")}<input name="website" type="url" defaultValue={partner.website_url ?? ""} maxLength={2048} placeholder="https://" /></label>
        </div>
      </fieldset>
      {error && <p className="partner-error" role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      <button className="button" disabled={busy || !hydrated} type="submit">{t(busy ? "Đang lưu…" : "Lưu thay đổi")}</button>
    </form>
  </section><PartnerBankAccount partnerId={partner.id} initialData={withdrawalData} /></>;
}
