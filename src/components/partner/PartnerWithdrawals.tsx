"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { Clock, Wallet } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { withdrawalDataSchema, withdrawalRequestSchema, withdrawalStatusLabels, type WithdrawalData } from "@/lib/partner-withdrawals";
import { formatPartnerMoney } from "./PartnerCommissions";

export function withdrawalReasonText(reason: string) {
  return reason === "Commission reversal: manual reconciliation required" ? "Hoàn trả hoa hồng: cần đối soát thủ công" : reason;
}

export function maskBankAccount(value: string) {
  return `${"•".repeat(Math.max(4, value.length - 4))}${value.slice(-4)}`;
}

const subscribe = () => () => {};
export function PartnerWithdrawals({ partnerId, initialData }: { partnerId: string; initialData?: WithdrawalData }) {
  const { t, locale } = useAppLocale();
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const requestKey = useRef<{ amount: string; key: string } | null>(null);
  async function mutate(method: "POST" | "PATCH", body: object) {
    if (inFlight.current) return false;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/partner/withdrawals", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const raw: unknown = await response.json();
      if (!response.ok) throw new Error(raw && typeof raw === "object" && "error" in raw && typeof raw.error === "string" ? raw.error : "Không xác nhận được thao tác. Hãy thử lại.");
      const saved = z.object({ requestId: z.string().uuid() }).safeParse(raw);
      if (!saved.success || (method === "PATCH" && "requestId" in body && body.requestId !== saved.data.requestId)) throw new Error("Không xác nhận được thao tác. Hãy thử lại.");
      router.refresh();
      try {
        const reload = await fetch("/api/partner/withdrawals", { cache: "no-store" });
        if (!reload.ok) throw new Error();
        setData(withdrawalDataSchema.parse(await reload.json()));
      } catch { setError("Đã lưu. Không tải lại được dữ liệu rút tiền."); return true; }
      setNotice(method === "POST" ? "Đã gửi yêu cầu rút tiền." : "Đã hủy yêu cầu rút tiền.");
      return true;
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError) ? failure.message : "Không xác nhận được thao tác. Hãy thử lại.");
      return false;
    } finally { inFlight.current = false; setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!requestKey.current || requestKey.current.amount !== amount) requestKey.current = { amount, key: crypto.randomUUID() };
    const input = withdrawalRequestSchema.safeParse({ partnerId, amount: Number(amount), idempotencyKey: requestKey.current.key });
    if (!input.success) { setError("Kiểm tra số tiền rút."); return; }
    if (await mutate("POST", input.data)) { requestKey.current = null; setAmount(""); }
  }
  if (!data) return <p role="alert">{t("Không tải được dữ liệu rút tiền. Hãy thử lại.")}</p>;
  const balanceLabels = [
    ["Số dư có thể rút", data.balance.available], ["Hoa hồng sau hoàn trả", data.balance.netEarned],
    ["Đã dành cho yêu cầu", data.balance.reserved], ["Đã chi trả", data.balance.paid],
  ] as const;
  const numericAmount = Number(amount);
  const validAmount = /^\d+$/.test(amount) && Number.isSafeInteger(numericAmount)
    && numericAmount > 0 && numericAmount <= data.balance.available;
  function changeAmount(value: string) {
    if (value !== amount) requestKey.current = null;
    setAmount(value);
  }
  return <section className="partner-withdrawals" aria-label={t("Rút tiền")}>
    <div className="partner-withdrawal-info"><Clock size={20} aria-hidden="true" /><p>{t("Yêu cầu rút tiền của bạn sẽ được Cardora phản hồi trong vòng 48 giờ kể từ khi gửi yêu cầu.")}</p></div>
    <dl className="partner-withdrawal-balances">{balanceLabels.map(([label, value]) => <div className={label === "Số dư có thể rút" ? "partner-balance-primary" : undefined} key={label}><dt>{t(label)}</dt><dd>{formatPartnerMoney(value, locale)}</dd></div>)}</dl>
    <div className="partner-withdrawal-request">
      <h2>{t("Yêu cầu rút tiền")}</h2>
      {data.bank ? <p>{t("Tài khoản nhận")}: {data.bank.bankName} · {maskBankAccount(data.bank.accountNumber)} · {data.bank.accountHolder} <Link href="/partner/settings">{t("Chỉnh sửa")}</Link></p> : <p>{t("Thêm tài khoản ngân hàng trước khi yêu cầu rút tiền.")} <Link href="/partner/settings">{t("Cài đặt")}</Link></p>}
      <form method="post" onSubmit={submit} aria-busy={busy}>
        <label>{t("Số tiền rút (VND)")}<input type="number" min="1" max={Math.max(0, data.balance.available)} step="1" required value={amount} disabled={busy || !hydrated || !data.bank} onChange={(event) => changeAmount(event.target.value)} /></label>
        <button className="partner-withdrawal-max" type="button" disabled={busy || !hydrated || !data.bank || data.balance.available <= 0} onClick={() => changeAmount(String(data.balance.available))}>{t("Rút tối đa")}</button>
        <button className="button" type="submit" disabled={busy || !hydrated || !data.bank || !validAmount}>{t("Gửi yêu cầu rút tiền")}</button>
      </form>
      {error && <p className="partner-error" role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
    </div>
    <h2>{t("Lịch sử rút tiền")}</h2>
    {!data.requests.length ? <div className="partner-empty-state"><Wallet size={28} aria-hidden="true" /><h3>{t("Chưa có yêu cầu rút tiền.")}</h3><p>{t("Yêu cầu rút tiền của bạn sẽ xuất hiện tại đây.")}</p></div> : <div className="partner-withdrawal-list">{data.requests.map((request) => <article key={request.id}>
      <div className="partner-withdrawal-title"><strong>{formatPartnerMoney(request.requestedAmount, locale)}</strong><span className={`partner-status partner-withdrawal-status-${request.status}`}>{t(withdrawalStatusLabels[request.status])}</span></div>
      <p>{new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(request.createdAt))} · {t("Phí")}: {formatPartnerMoney(request.feeAmount, locale)} · {t("Thực nhận")}: {formatPartnerMoney(request.netAmount, locale)}</p>
      <p>{request.bank.bankName} · {maskBankAccount(request.bank.accountNumber)} · {request.bank.accountHolder}</p>
      {request.reason && <p>{t("Lý do")}: {t(withdrawalReasonText(request.reason))}</p>}
      {request.transferReference && <p>{t("Mã chuyển khoản")}: {request.transferReference}</p>}
      {request.reconciliationRequired && <p>{t("Yêu cầu cần được đối soát với Cardora.")}</p>}
      <details><summary>{t("Lịch sử xử lý")}</summary><ul>{request.history.map((entry, index) => <li key={`${entry.at}-${index}`}>{entry.from ? `${t(withdrawalStatusLabels[entry.from])} → ` : ""}{t(withdrawalStatusLabels[entry.to])} · {new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(entry.at))}{entry.reason ? ` · ${t(withdrawalReasonText(entry.reason))}` : ""}{entry.acknowledged ? ` · ${t("Đã xác nhận đối soát")}` : ""}</li>)}</ul></details>
      {request.status === "pending" && <div className="partner-cancel-request"><label>{t("Lý do hủy")}<input value={reason[request.id] ?? ""} onChange={(event) => setReason({ ...reason, [request.id]: event.target.value })} maxLength={1000} disabled={busy} /></label>
        <button type="button" disabled={busy || !reason[request.id]?.trim()} onClick={() => void mutate("PATCH", { requestId: request.id, action: "cancel", reason: reason[request.id].trim() })}>{t("Hủy yêu cầu")}</button></div>}
    </article>)}</div>}
  </section>;
}
