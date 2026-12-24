"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { CalendarDays, CheckCircle2, CircleDollarSign, Clipboard, CreditCard, FileHeart, Info, ReceiptText, Send, X } from "lucide-react";
import { PlanEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { getTemplate } from "@/lib/catalog";
import { localImageRepository } from "@/lib/wedding-images";
import { imageSourceSchema } from "@/lib/wedding-modules";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { invalidateInvitationDashboard } from "@/lib/invitation-dashboard-cache";
import {
  formatPaymentAmount, formatPaymentDate, paymentHistorySchema, paymentLabels, planLabels, publicationLabels,
  type PaymentHistoryItem,
} from "@/lib/payment-history";
import type { z } from "zod";
import { publicSiteOrigin } from "@/lib/site-metadata";

type History = z.infer<typeof paymentHistorySchema>;
type Status = "all" | PaymentHistoryItem["status"];

function Details({ item, onClose, onRetry, retrying, recoveryError }: { item: PaymentHistoryItem; onClose: () => void; onRetry: () => void; retrying: boolean; recoveryError: string }) {
  const { t, locale } = useAppLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element?.showModal();
    return () => { if (element?.open) element.close(); document.body.style.overflow = previousOverflow; };
  }, []);
  useEffect(() => {
    let active = true;
    let url = "";
    if (item.coverImage && imageSourceSchema.safeParse(item.coverImage).success) {
      if (item.coverImage.startsWith("local-image:")) {
        void localImageRepository.read(item.coverImage).then((blob) => {
          if (active) { url = URL.createObjectURL(blob); setImage(url); }
        }).catch(() => { if (active) setImageFailed(true); });
      }
    }
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [item.coverImage]);
  const fallback = item.templateId ? getTemplate(item.templateId)?.image : undefined;
  const resolvedImage = item.coverImage && !item.coverImage.startsWith("local-image:") && imageSourceSchema.safeParse(item.coverImage).success ? item.coverImage : image;
  const paymentTone = item.status === "paid" ? "success" : item.status === "pending" ? "pending" : "error";
  const publicationStatus = item.publicationStatus ?? "unknown";
  const publicationTone = publicationStatus === "published" ? "success" : publicationStatus === "failed" ? "error" : "neutral";
  return <dialog ref={dialog} className="payment-history-dialog" aria-labelledby="payment-details-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
  }}>
    <div className="payment-history-dialog-heading"><h2 id="payment-details-title"><ReceiptText size={24} aria-hidden="true" />{t("Chi tiết giao dịch")}</h2><button type="button" className="payment-details-close" onClick={onClose} aria-label={t("Đóng")}><X size={20} /></button></div>
    <div className="payment-details-layout">
      <div className="payment-details-cover">
        {(resolvedImage && !imageFailed || fallback) ? <Image src={resolvedImage && !imageFailed ? resolvedImage : fallback!} width={280} height={350} unoptimized alt={`${t("Ảnh bìa")} ${item.invitationName}`} onError={() => setImageFailed(true)} /> : <div className="payment-details-cover-empty"><FileHeart size={30} aria-hidden="true" /><span>{t("Không có ảnh bìa")}</span></div>}
      </div>
      <dl className="payment-history-details">
        <div><dt><Clipboard size={15} />{t("Mã đơn thanh toán")}</dt><dd><span>{item.orderCode}</span><button type="button" className="payment-details-copy" aria-label={t("Sao chép mã đơn thanh toán")} onClick={async () => { try { await navigator.clipboard.writeText(String(item.orderCode)); setCopyStatus("Đã sao chép mã đơn."); } catch { setCopyStatus("Không sao chép được mã đơn."); } }}><Clipboard size={15} /></button></dd></div>
        <div><dt><FileHeart size={15} />{t("Tên thiệp")}</dt><dd>{item.invitationName}</dd></div>
        {item.invitationTitle && item.invitationTitle !== item.invitationName && <div><dt>{t("Tiêu đề thiệp")}</dt><dd>{item.invitationTitle}</dd></div>}
        <div><dt><ReceiptText size={15} />{t("Gói đã chọn")}</dt><dd><PlanEntitlementLabel plan={item.plan} /></dd></div>
        <div><dt><CircleDollarSign size={15} />{t("Số tiền")}</dt><dd className="payment-details-amount">{formatPaymentAmount(item.amount)}</dd></div>
        <div><dt><CalendarDays size={15} />{t("Ngày tạo")}</dt><dd>{formatPaymentDate(item.createdAt, locale)}</dd></div>
        <div><dt><CheckCircle2 size={15} />{t("Ngày xác nhận thanh toán")}</dt><dd>{item.paidAt ? formatPaymentDate(item.paidAt, locale) : t("Chưa được xác nhận")}</dd></div>
        <div><dt><CreditCard size={15} />{t("Thanh toán")}</dt><dd><span className={`payment-details-status is-${paymentTone}`}>{t(paymentLabels[item.status])}</span></dd></div>
        <div><dt><Send size={15} />{t("Xuất bản thiệp")}</dt><dd><span className={`payment-details-status is-${publicationTone}`}>{t(publicationLabels[publicationStatus])}</span></dd></div>
        {item.publishedAt && <div><dt>{t("Ngày xuất bản")}</dt><dd>{formatPaymentDate(item.publishedAt, locale)}</dd></div>}
        {item.publicationExpiresAt && <div><dt>{t("Ngày hết hạn")}</dt><dd>{formatPaymentDate(item.publicationExpiresAt, locale)}</dd></div>}
        {item.publicPath && <div><dt>{t("Đường dẫn thiệp")}</dt><dd><a href={item.publicPath} target="_blank" rel="noreferrer">{item.publicPath}</a></dd></div>}
      </dl>
    </div>
    {item.publicPath && <div className="payment-details-actions"><a href={item.publicPath} target="_blank" rel="noreferrer">{t("Xem thiệp")}</a>{" · "}<button type="button" onClick={async () => { try { await navigator.clipboard.writeText(new URL(item.publicPath!, publicSiteOrigin(window.location.origin)).href); setCopyStatus("Đã sao chép liên kết thiệp."); } catch { setCopyStatus("Không sao chép được liên kết. Hãy thử lại."); } }}>{t("Sao chép liên kết")}</button></div>}
    {item.status === "pending" && item.invitationId && item.invitationStatus && <p><a href={`/editor/cloud/${item.invitationId}?publish=1`}>{t("Tiếp tục thanh toán")}</a></p>}
    {item.status === "paid" && ["pending", "failed"].includes(publicationStatus) && item.orderId && <button type="button" disabled={retrying} onClick={onRetry}>{t(retrying ? "Đang kiểm tra…" : "Thử xuất bản lại")}</button>}
    {recoveryError && <p role="alert">{t(recoveryError)}</p>}
    {copyStatus && <p className="payment-details-feedback" role="status">{t(copyStatus)}</p>}
    <p className="payment-details-note"><Info size={16} aria-hidden="true" />{t("Thanh toán được xác nhận và xuất bản thiệp là hai bước riêng biệt.")}</p>
  </dialog>;
}

export function PaymentHistory() {
  const { t, locale } = useAppLocale();
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<PaymentHistoryItem | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ q: search, status, page: String(page) });
        const response = await fetch(`/api/payment-history?${params}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 401 ? "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." : "Không tải được lịch sử thanh toán. Hãy thử lại.");
        const parsed = paymentHistorySchema.safeParse(await response.json());
        if (!parsed.success) throw new Error("Dữ liệu thanh toán không hợp lệ. Hãy thử lại.");
        if (!controller.signal.aborted) {
          setHistory(parsed.data);
          setSelected((current) => current ? parsed.data.items.find((item) => item.orderCode === current.orderCode) ?? current : null);
        }
      } catch (failure) {
        if (!controller.signal.aborted) { setHistory(null); setError(failure instanceof Error ? failure.message : "Không tải được lịch sử thanh toán. Hãy thử lại."); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [page, retry, search, status]);

  useEffect(() => {
    if (!selected || (selected.status !== "pending" && !(selected.status === "paid" && ["pending", "failed"].includes(selected.publicationStatus ?? "")))) return;
    const timer = window.setInterval(() => { if (!document.hidden) setRetry((value) => value + 1); }, 15000);
    return () => window.clearInterval(timer);
  }, [selected]);
  useEffect(() => {
    if (selected?.publicationStatus === "published") {
      invalidateInvitationDashboard();
      window.dispatchEvent(new CustomEvent("cardora:publications-updated", { detail: selected.invitationId }));
    }
  }, [selected?.invitationId, selected?.publicationStatus]);

  async function recover(item: PaymentHistoryItem) {
    if (!item.orderId || recovering) return;
    setRecovering(true); setRecoveryError("");
    try {
      const response = await fetch("/api/payments/status", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId: item.orderId }),
      });
      if (!response.ok) throw new Error(response.status === 409
        ? "Đơn cần được đối soát. Không tạo đơn thanh toán mới."
        : "Chưa thể xác nhận xuất bản. Hãy thử lại với đơn hiện tại.");
      const result = await response.json();
      if (result.status === "paid" && result.fulfillmentStatus === "completed") {
        invalidateInvitationDashboard();
        window.dispatchEvent(new CustomEvent("cardora:publications-updated", { detail: item.invitationId }));
      }
      setRetry((value) => value + 1);
    } catch (failure) {
      setRecoveryError(failure instanceof Error ? failure.message : "Chưa thể xác nhận xuất bản. Hãy thử lại với đơn hiện tại.");
    } finally { setRecovering(false); }
  }
  const pages = Math.max(1, Math.ceil((history?.total ?? 0) / (history?.pageSize ?? 10)));
  return <main id="main-content" className="invitation-dashboard payment-history">
    <div className="invitation-dashboard-inner">
      <header className="invitation-dashboard-heading"><div><h1>{t("Lịch sử thanh toán")}</h1><p>{t("Theo dõi thanh toán và trạng thái xuất bản thiệp của bạn.")}</p></div></header>
      {history && <div className="invitation-dashboard-stats" aria-label={t("Tổng quan thanh toán")}>
        <div><strong>{formatPaymentAmount(history.verifiedAmount)}</strong><span>{t("Tổng tiền đã xác nhận")}</span></div>
        <div><strong>{history.verifiedCount}</strong><span>{t("Giao dịch đã thanh toán")}</span></div>
      </div>}
      <form className="payment-history-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(input.trim()); }}>
        <label>{t("Tìm mã đơn hoặc tên thiệp")}<input value={input} maxLength={200} onChange={(event) => setInput(event.target.value)} type="search" /></label>
        <button type="submit">{t("Tìm kiếm")}</button>
        <label>{t("Trạng thái thanh toán")}<select value={status} onChange={(event) => { setStatus(event.target.value as Status); setPage(1); }}>
          <option value="all">{t("Tất cả")}</option>{Object.entries(paymentLabels).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
        </select></label>
      </form>
      {loading ? <p role="status">{t("Đang tải lịch sử thanh toán…")}</p> : error ? <div className="account-error" role="alert">{t(error)} <button type="button" onClick={() => setRetry((value) => value + 1)}>{t("Thử lại")}</button></div>
        : history && history.items.length === 0 ? <div className="invitation-dashboard-empty"><h2>{t("Không có giao dịch phù hợp")}</h2><p>{t(search || status !== "all" ? "Hãy thử từ khóa hoặc trạng thái khác." : "Các giao dịch của bạn sẽ xuất hiện tại đây.")}</p></div>
        : <div className="payment-history-list" aria-label={t("Danh sách giao dịch")}>{history?.items.map((item) => <article className="payment-history-row" key={item.orderCode}>
          <div className="payment-history-main"><h2>{item.invitationName}</h2><p>{t("Mã đơn")} {item.orderCode} · {planLabels[item.plan]}</p><p>{t("Tạo ngày")} {formatPaymentDate(item.createdAt, locale)}</p><p>{item.paidAt ? `${t("Xác nhận")} ${formatPaymentDate(item.paidAt, locale)}` : t("Chưa xác nhận thanh toán")}</p></div>
          <div className="payment-history-state"><strong>{formatPaymentAmount(item.amount)}</strong><span>{t(paymentLabels[item.status])}</span><span>{t("Xuất bản")}: {t(publicationLabels[item.publicationStatus ?? "unknown"])}</span><button type="button" onClick={() => { setSelected(item); setRecoveryError(""); }} aria-label={`${t("Chi tiết giao dịch")} ${item.orderCode}`}>{t("Xem chi tiết")}</button></div>
        </article>)}</div>}
      {!loading && history && history.total > 0 && <nav className="payment-history-pagination" aria-label={t("Phân trang giao dịch")}><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>{t("Trang trước")}</button><span>{t("Trang")} {page} / {pages}</span><button type="button" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>{t("Trang sau")}</button></nav>}
      {selected && <Details item={selected} onClose={() => setSelected(null)} retrying={recovering} recoveryError={recoveryError} onRetry={() => void recover(selected)} />}
    </div>
  </main>;
}
