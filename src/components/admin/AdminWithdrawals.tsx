"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { adminWithdrawalDataSchema, withdrawalStatusLabels, type WithdrawalData } from "@/lib/partner-withdrawals";
import { formatPartnerMoney } from "@/components/partner/PartnerCommissions";
import { withdrawalReasonText } from "@/components/partner/PartnerWithdrawals";

type AdminData = { config: WithdrawalData["config"]; requests: WithdrawalData["requests"]; balances: Record<string, WithdrawalData["balance"]> };
type Request = WithdrawalData["requests"][number];

function WithdrawalDialog({ children, title, onClose, busy }: { children: ReactNode; title: string; onClose: () => void; busy: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className="admin-withdrawal-dialog" aria-label={title} onCancel={(event) => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    {children}
  </dialog>;
}

function dateInVietnam(date: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(date));
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function AdminWithdrawals() {
  const { t, locale } = useAppLocale();
  const router = useRouter();
  const [data, setData] = useState<AdminData>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Request | null>(null);
  const [dialog, setDialog] = useState<"detail" | "paid" | "reject">("detail");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [noTransfer, setNoTransfer] = useState(false);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const inFlight = useRef(false);
  const uploadId = useRef("");
  const previewRef = useRef("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/withdrawals", { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const result = adminWithdrawalDataSchema.parse(await response.json());
      if (!controller.signal.aborted) setData(result);
    }).catch(() => { if (!controller.signal.aborted) setError("Không tải được dữ liệu rút tiền. Hãy thử lại."); });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current); }, []);
  function chooseReceipt(file: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = "";
    setPreview(""); setReceipt(null); uploadId.current = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
      setError("Chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.");
      return;
    }
    uploadId.current = crypto.randomUUID();
    previewRef.current = URL.createObjectURL(file);
    setPreview(previewRef.current); setReceipt(file); setError("");
  }
  async function copyAccount() {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected.bank.accountNumber);
      setError("");
      setNotice("Đã sao chép số tài khoản.");
    } catch {
      setError("Không sao chép được số tài khoản.");
    }
  }
  function choose(request: Request) {
    chooseReceipt(null); setSelected(request); setDialog("detail"); setReason(""); setNotes(""); setAcknowledged(false); setConfirmed(false); setNoTransfer(false); setError(""); setNotice("");
  }
  async function mutate(body: object | FormData) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const isReceipt = body instanceof FormData;
      const response = await fetch(isReceipt ? "/api/admin/withdrawals/receipt" : "/api/admin/withdrawals", {
        method: "POST", ...(isReceipt ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const raw: unknown = await response.json();
      if (!response.ok) throw new Error(raw && typeof raw === "object" && "error" in raw && typeof raw.error === "string" ? raw.error : "Không xác nhận được thao tác. Hãy thử lại.");
      if (!raw || typeof raw !== "object" || !("saved" in raw) || raw.saved !== true) throw new Error("Không xác nhận được thao tác. Hãy thử lại.");
      chooseReceipt(null); setSelected(null); setData(undefined); setNotice("Đã lưu thay đổi rút tiền."); router.refresh(); setRevision((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError) ? failure.message : "Không xác nhận được thao tác. Hãy thử lại.");
    } finally { inFlight.current = false; setBusy(false); }
  }
  function action(kind: "process" | "reject" | "paid") {
    if (!selected) return;
    if (kind === "reject") {
      if (!reason.trim() || (selected.status === "processing" && !noTransfer)) { setError("Nhập lý do và xác nhận chưa chuyển tiền nếu đang xử lý."); return; }
      void mutate({ requestId: selected.id, action: kind, reason: reason.trim(), ...(selected.status === "processing" ? { confirmNoTransfer: true } : {}) });
    } else if (kind === "paid") {
      if (!receipt || !confirmed || (selected.reconciliationRequired && (!acknowledged || !notes.trim()))) { setError("Cần xác nhận chuyển khoản và đối soát nếu có rủi ro."); return; }
      const form = new FormData();
      form.append("data", JSON.stringify({ requestId: selected.id, uploadId: uploadId.current, notes, acknowledge: acknowledged, confirmed }));
      form.append("file", receipt);
      void mutate(form);
    } else void mutate({ requestId: selected.id, action: kind });
  }
  const requests = data?.requests.filter((request) => {
    const day = dateInVietnam(request.createdAt);
    const query = search.trim().toLocaleLowerCase(locale);
    return (!query || request.partnerName.toLocaleLowerCase(locale).includes(query) || request.id.toLowerCase().includes(query))
      && (status === "all" || request.status === status) && (!from || day >= from) && (!to || day <= to);
  }) ?? [];
  const balance = selected && data?.balances[selected.partnerId];
  return <div className="admin-withdrawals" lang={locale}>
    <h1>{t("Rút tiền đối tác")}</h1>
    <p>{t("Cardora chuyển khoản thủ công. Bắt đầu xử lý không có nghĩa là đã chuyển tiền.")}</p>
    {error && !selected && <p className="revenue-error" role="alert">{t(error)} <button type="button" onClick={() => { setError(""); setRevision((value) => value + 1); }}>{t("Tải lại")}</button></p>}
    {notice && <p role="status">{t(notice)}</p>}
    {!data ? <p role="status">{t("Đang tải rút tiền…")}</p> : <>
      <div className="admin-withdrawal-summary" aria-label={t("Tổng quan yêu cầu rút tiền")}>
        {([
          ["Tất cả yêu cầu", data.requests.length],
          ["Chờ xử lý", data.requests.filter((request) => request.status === "pending").length],
          ["Đang xử lý", data.requests.filter((request) => request.status === "processing").length],
          ["Đã thanh toán", data.requests.filter((request) => request.status === "paid").length],
        ] as const).map(([label, count]) => <div key={label}><span>{t(label)}</span><strong>{new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN").format(count)}</strong></div>)}
      </div>
      <section><h2>{t("Yêu cầu rút tiền")}</h2>
        <div className="admin-withdrawal-filters">
          <label>{t("Tìm đối tác hoặc mã yêu cầu")}<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label>{t("Trạng thái")}<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">{t("Tất cả")}</option>{Object.entries(withdrawalStatusLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
          <label>{t("Từ ngày")}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>{t("Đến ngày")}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        {!requests.length ? <p>{t("Không có yêu cầu rút tiền phù hợp.")}</p> : <div className="admin-withdrawal-list">{requests.map((request) => <article key={request.id}>
          <div className="admin-withdrawal-title"><h3>{request.partnerName}</h3><span className={`admin-payment-status status-${request.status}`}>{t(withdrawalStatusLabels[request.status])}</span></div>
          <p>{formatPartnerMoney(request.requestedAmount, locale)} · {t("Phí")}: {formatPartnerMoney(request.feeAmount, locale)} · {t("Thực nhận")}: {formatPartnerMoney(request.netAmount, locale)}</p>
          <p>{new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(request.createdAt))}</p>
          {request.reconciliationRequired && <p className="admin-withdrawal-warning">{t("Cần đối soát trước khi đánh dấu đã chi trả.")}</p>}
          {data.balances[request.partnerId] && <p>{t("Số dư có thể rút")}: {formatPartnerMoney(data.balances[request.partnerId].available, locale)}</p>}
          <button type="button" className="button button-outline" disabled={busy} onClick={() => choose(request)}>{t("Xem chi tiết")}</button>
        </article>)}</div>}
      </section>
      {selected && dialog === "detail" && <WithdrawalDialog key="detail" title={t("Chi tiết yêu cầu")} onClose={() => setSelected(null)} busy={busy}><section className="admin-withdrawal-review" aria-labelledby="admin-withdrawal-review-title">
        <h2 id="admin-withdrawal-review-title">{t("Chi tiết yêu cầu")}: {selected.partnerName}</h2>
        <p>{t("Tài khoản nhận")}: {selected.bank.bankName} · {selected.bank.accountNumber} · {selected.bank.accountHolder}</p>
        <button type="button" className="button button-outline" onClick={() => void copyAccount()}>{t("Sao chép số tài khoản")}</button>
        {notice && <p role="status">{t(notice)}</p>}
        <p>{t("Thực nhận")}: <strong>{formatPartnerMoney(selected.netAmount, locale)}</strong></p>
        {balance ? <dl className="admin-withdrawal-balances">{([
          ["Tổng hoa hồng trước hoàn trả", balance.grossEarned], ["Hoàn trả hoa hồng", balance.reversed],
          ["Hoa hồng sau hoàn trả", balance.netEarned], ["Đang giữ", balance.holding],
          ["Đã dành cho yêu cầu", balance.reserved], ["Số dư có thể rút", balance.available], ["Đã chi trả", balance.paid],
        ] as const).map(([label, amount]) => <div key={label}><dt>{t(label)}</dt><dd>{formatPartnerMoney(amount, locale)}</dd></div>)}</dl> : <p role="alert">{t("Không có số dư đối tác trong dữ liệu đối soát.")}</p>}
        {selected.transferReference && <p>{t("Mã chuyển khoản")}: {selected.transferReference}</p>}
        {selected.hasReceipt && <p><a href={`/api/admin/withdrawals/receipt?id=${encodeURIComponent(selected.id)}`} target="_blank" rel="noopener noreferrer">{t("Xem biên lai chuyển khoản")}</a></p>}
        {selected.reason && <p>{t("Lý do")}: {t(withdrawalReasonText(selected.reason))}</p>}
        {selected.reconciliationRequired && <p className="admin-withdrawal-warning">{t("Cần đối soát trước khi đánh dấu đã chi trả.")}</p>}
        <details><summary>{t("Lịch sử xử lý")}</summary><ul>{selected.history.map((entry, index) => <li key={`${entry.at}-${index}`}>{entry.from ? `${t(withdrawalStatusLabels[entry.from])} → ` : ""}{t(withdrawalStatusLabels[entry.to])} · {new Date(entry.at).toLocaleString(locale === "en" ? "en-GB" : "vi-VN")} · {entry.actor}{entry.reason ? ` · ${t(withdrawalReasonText(entry.reason))}` : ""}{entry.acknowledged ? ` · ${t("Đã xác nhận đối soát")}` : ""}</li>)}</ul></details>
        {selected.status === "pending" && <button className="button" type="button" disabled={busy || selected.reconciliationRequired} onClick={() => action("process")}>{t("Bắt đầu xử lý")}</button>}
        {selected.status === "processing" && <button type="button" className="button" disabled={busy} onClick={() => { setError(""); setDialog("paid"); }}>{t("Đánh dấu đã chi trả")}</button>}
        {(selected.status === "pending" || selected.status === "processing") && <button type="button" className="button button-outline" disabled={busy} onClick={() => { setError(""); setDialog("reject"); }}>{t("Từ chối yêu cầu")}</button>}
        {error && <p className="revenue-error" role="alert">{t(error)}</p>}
        <button type="button" className="button button-outline" disabled={busy} onClick={() => setSelected(null)}>{t("Đóng")}</button>
      </section></WithdrawalDialog>}
      {selected && dialog === "paid" && <WithdrawalDialog key="paid" title={t("Đánh dấu đã chi trả")} onClose={() => setDialog("detail")} busy={busy}><section className="admin-withdrawal-review">
        <h2>{t("Đánh dấu đã chi trả")}</h2>
        <p>{t("Tài khoản nhận")}: {selected.bank.bankName} · {selected.bank.accountNumber} · {selected.bank.accountHolder}</p>
        <button type="button" className="button button-outline" onClick={() => void copyAccount()}>{t("Sao chép số tài khoản")}</button>
        {notice && <p role="status">{t(notice)}</p>}
        <p>{t("Thực nhận")}: <strong>{formatPartnerMoney(selected.netAmount, locale)}</strong></p>
        <div className="admin-withdrawal-action">
          <label>{t("Ảnh biên lai chuyển khoản")}<input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { chooseReceipt(event.target.files?.[0] ?? null); event.target.value = ""; }} /></label>
          <small>{t("JPG, PNG hoặc WebP, tối đa 5 MB.")}</small>
          {receipt && preview && <div className="admin-withdrawal-receipt-preview">
            {/* Local object URL previews the exact file selected for upload. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt={t("Xem trước biên lai")} />
            <span>{receipt.name}</span>
            <button type="button" className="button button-outline" disabled={busy} onClick={() => chooseReceipt(null)}>{t("Xóa biên lai")}</button>
          </div>}
          <label>{t(selected.reconciliationRequired ? "Lý do đối soát" : "Ghi chú (không bắt buộc)")}<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} disabled={busy} /></label>
          {selected.reconciliationRequired && <>
            <label className="admin-withdrawal-check"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} disabled={busy} />{t("Tôi đã đối soát và chấp nhận rủi ro.")}</label></>}
          <label className="admin-withdrawal-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={busy} />{t("Tôi xác nhận đã chuyển khoản thủ công.")}</label>
          <button type="button" className="button" disabled={busy || !confirmed || !receipt || (selected.reconciliationRequired && (!acknowledged || !notes.trim()))} onClick={() => action("paid")}>{t(busy ? "Đang lưu biên lai…" : "Đánh dấu đã chi trả")}</button>
        </div>
        {error && <p className="revenue-error" role="alert">{t(error)}</p>}
        <button type="button" className="button button-outline" disabled={busy} onClick={() => setDialog("detail")}>{t("Quay lại")}</button>
      </section></WithdrawalDialog>}
      {selected && dialog === "reject" && <WithdrawalDialog key="reject" title={t("Từ chối yêu cầu")} onClose={() => setDialog("detail")} busy={busy}><section className="admin-withdrawal-review">
        <h2>{t("Từ chối yêu cầu")}</h2>
        <p>{selected.partnerName} · {formatPartnerMoney(selected.requestedAmount, locale)}</p>
        <div className="admin-withdrawal-action">
          <label>{t("Lý do từ chối")}<textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} disabled={busy} /></label>
          {selected.status === "processing" && <label className="admin-withdrawal-check"><input type="checkbox" checked={noTransfer} onChange={(event) => setNoTransfer(event.target.checked)} disabled={busy} />{t("Tôi xác nhận chưa chuyển tiền.")}</label>}
          <button type="button" className="button button-outline" disabled={busy || !reason.trim() || (selected.status === "processing" && !noTransfer)} onClick={() => action("reject")}>{t("Từ chối yêu cầu")}</button>
        </div>
        {error && <p className="revenue-error" role="alert">{t(error)}</p>}
        <button type="button" className="button button-outline" disabled={busy} onClick={() => setDialog("detail")}>{t("Quay lại")}</button>
      </section></WithdrawalDialog>}
    </>}
  </div>;
}
