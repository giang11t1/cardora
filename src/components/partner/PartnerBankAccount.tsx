"use client";

import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { bankAccountSchema, withdrawalDataSchema, type WithdrawalData } from "@/lib/partner-withdrawals";

const subscribe = () => () => {};
export function PartnerBankAccount({ partnerId, initialData }: { partnerId: string; initialData?: WithdrawalData }) {
  const { t } = useAppLocale();
  const router = useRouter();
  const [bank, setBank] = useState(initialData?.bank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const input = bankAccountSchema.safeParse({ partnerId, bankName: form.get("bankName"), accountNumber: form.get("accountNumber"), accountHolder: form.get("accountHolder") });
    if (!input.success) { setError("Kiểm tra thông tin tài khoản ngân hàng."); return; }
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/partner/bank-account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input.data) });
      const raw: unknown = await response.json();
      if (!response.ok) throw new Error(raw && typeof raw === "object" && "error" in raw && typeof raw.error === "string" ? raw.error : "Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại.");
      if (!raw || typeof raw !== "object" || !("saved" in raw) || raw.saved !== true) throw new Error("Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại.");
      router.refresh();
      const reload = await fetch("/api/partner/withdrawals", { cache: "no-store" });
      if (!reload.ok) throw new Error("Đã lưu. Không tải lại được dữ liệu rút tiền.");
      const data = withdrawalDataSchema.parse(await reload.json());
      setBank(data.bank); setNotice("Đã lưu tài khoản ngân hàng.");
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError) ? failure.message : "Không xác nhận được thay đổi. Hãy tải lại hoặc thử lưu lại.");
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="partner-bank" aria-labelledby="partner-bank-title">
    <h2 id="partner-bank-title">{t("Tài khoản ngân hàng")}</h2>
    <p>{t("Thông tin này được dùng để Cardora chuyển tiền thủ công.")}</p>
    {initialData ? <form className="partner-form partner-settings-form" method="post" onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy || !hydrated}><div className="partner-form-grid">
        <label>{t("Ngân hàng")}<input name="bankName" defaultValue={bank?.bankName ?? ""} required minLength={2} maxLength={120} /></label>
        <label>{t("Số tài khoản")}<input name="accountNumber" defaultValue={bank?.accountNumber ?? ""} required pattern="[A-Za-z0-9]{6,34}" maxLength={34} autoComplete="off" /></label>
        <label>{t("Chủ tài khoản")}<input name="accountHolder" defaultValue={bank?.accountHolder ?? ""} required minLength={2} maxLength={120} /></label>
      </div></fieldset>
      {error && <p className="partner-error" role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      <button className="button" type="submit" disabled={busy || !hydrated}>{t(busy ? "Đang lưu…" : "Lưu tài khoản ngân hàng")}</button>
    </form> : <p role="alert">{t("Không tải được dữ liệu rút tiền. Hãy thử lại.")}</p>}
  </section>;
}
