"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { CalendarDays, CheckCircle2, CircleDollarSign, Clipboard, CreditCard, FileHeart, Info, ReceiptText, Send, X } from "lucide-react";
import { PlanEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { getTemplate } from "@/lib/catalog";
import { localImageRepository } from "@/lib/wedding-images";
import { imageSourceSchema } from "@/lib/wedding-modules";
import {
  formatPaymentAmount, formatPaymentDate, fulfillmentLabels, paymentHistorySchema, paymentLabels, planLabels,
  type PaymentHistoryItem,
} from "@/lib/payment-history";
import type { z } from "zod";

type History = z.infer<typeof paymentHistorySchema>;
type Status = "all" | PaymentHistoryItem["status"];

function Details({ item, onClose }: { item: PaymentHistoryItem; onClose: () => void }) {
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
  const publication = item.fulfillmentStatus === "completed" ? item.invitationStatus === "published" ? "Đã xuất bản" : item.invitationStatus === "draft" ? "Chưa xuất bản" : "Không xác định" : item.status === "paid" ? fulfillmentLabels[item.fulfillmentStatus] : "Chưa bắt đầu";
  const publicationTone = item.fulfillmentStatus === "completed" && item.invitationStatus === "published" ? "success" : item.status === "paid" && item.fulfillmentStatus === "failed" ? "error" : "neutral";
  return <dialog ref={dialog} className="payment-history-dialog" aria-labelledby="payment-details-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
  }}>
    <div className="payment-history-dialog-heading"><h2 id="payment-details-title"><ReceiptText size={24} aria-hidden="true" />Chi tiết giao dịch</h2><button type="button" className="payment-details-close" onClick={onClose} aria-label="Đóng"><X size={20} /></button></div>
    <div className="payment-details-layout">
      <div className="payment-details-cover">
        {(resolvedImage && !imageFailed || fallback) ? <Image src={resolvedImage && !imageFailed ? resolvedImage : fallback!} width={280} height={350} unoptimized alt={`Ảnh bìa ${item.invitationName}`} onError={() => setImageFailed(true)} /> : <div className="payment-details-cover-empty"><FileHeart size={30} aria-hidden="true" /><span>Không có ảnh bìa</span></div>}
      </div>
      <dl className="payment-history-details">
        <div><dt><Clipboard size={15} />Mã đơn thanh toán</dt><dd><span>{item.orderCode}</span><button type="button" className="payment-details-copy" aria-label="Sao chép mã đơn thanh toán" onClick={async () => { try { await navigator.clipboard.writeText(String(item.orderCode)); setCopyStatus("Đã sao chép mã đơn."); } catch { setCopyStatus("Không sao chép được mã đơn."); } }}><Clipboard size={15} /></button></dd></div>
        <div><dt><FileHeart size={15} />Tên thiệp</dt><dd>{item.invitationName}</dd></div>
        <div><dt><ReceiptText size={15} />Gói đã chọn</dt><dd><PlanEntitlementLabel plan={item.plan} /></dd></div>
        <div><dt><CircleDollarSign size={15} />Số tiền</dt><dd className="payment-details-amount">{formatPaymentAmount(item.amount)}</dd></div>
        <div><dt><CalendarDays size={15} />Ngày tạo</dt><dd>{formatPaymentDate(item.createdAt)}</dd></div>
        <div><dt><CheckCircle2 size={15} />Ngày xác nhận thanh toán</dt><dd>{item.paidAt ? formatPaymentDate(item.paidAt) : "Chưa được xác nhận"}</dd></div>
        <div><dt><CreditCard size={15} />Thanh toán</dt><dd><span className={`payment-details-status is-${paymentTone}`}>{paymentLabels[item.status]}</span></dd></div>
        <div><dt><Send size={15} />Xuất bản thiệp</dt><dd><span className={`payment-details-status is-${publicationTone}`}>{publication}</span></dd></div>
      </dl>
    </div>
    {copyStatus && <p className="payment-details-feedback" role="status">{copyStatus}</p>}
    <p className="payment-details-note"><Info size={16} aria-hidden="true" />Thanh toán được xác nhận và xuất bản thiệp là hai bước riêng biệt.</p>
  </dialog>;
}

export function PaymentHistory() {
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<PaymentHistoryItem | null>(null);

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
        if (!controller.signal.aborted) setHistory(parsed.data);
      } catch (failure) {
        if (!controller.signal.aborted) { setHistory(null); setError(failure instanceof Error ? failure.message : "Không tải được lịch sử thanh toán. Hãy thử lại."); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [page, retry, search, status]);

  const pages = Math.max(1, Math.ceil((history?.total ?? 0) / (history?.pageSize ?? 10)));
  return <main id="main-content" className="invitation-dashboard payment-history">
    <div className="invitation-dashboard-inner">
      <header className="invitation-dashboard-heading"><div><h1>Lịch sử thanh toán</h1><p>Theo dõi thanh toán và trạng thái xuất bản thiệp của bạn.</p></div></header>
      {history && <div className="invitation-dashboard-stats" aria-label="Tổng quan thanh toán">
        <div><strong>{formatPaymentAmount(history.verifiedAmount)}</strong><span>Tổng tiền đã xác nhận</span></div>
        <div><strong>{history.verifiedCount}</strong><span>Giao dịch đã thanh toán</span></div>
      </div>}
      <form className="payment-history-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(input.trim()); }}>
        <label>Tìm mã đơn hoặc tên thiệp<input value={input} maxLength={200} onChange={(event) => setInput(event.target.value)} type="search" /></label>
        <button type="submit">Tìm kiếm</button>
        <label>Trạng thái thanh toán<select value={status} onChange={(event) => { setStatus(event.target.value as Status); setPage(1); }}>
          <option value="all">Tất cả</option>{Object.entries(paymentLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></label>
      </form>
      {loading ? <p role="status">Đang tải lịch sử thanh toán…</p> : error ? <div className="account-error" role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Thử lại</button></div>
        : history && history.items.length === 0 ? <div className="invitation-dashboard-empty"><h2>Không có giao dịch phù hợp</h2><p>{search || status !== "all" ? "Hãy thử từ khóa hoặc trạng thái khác." : "Các giao dịch của bạn sẽ xuất hiện tại đây."}</p></div>
        : <div className="payment-history-list" aria-label="Danh sách giao dịch">{history?.items.map((item) => <article className="payment-history-row" key={item.orderCode}>
          <div className="payment-history-main"><h2>{item.invitationName}</h2><p>Mã đơn {item.orderCode} · {planLabels[item.plan]}</p><p>Tạo ngày {formatPaymentDate(item.createdAt)}</p><p>{item.paidAt ? `Xác nhận ${formatPaymentDate(item.paidAt)}` : "Chưa xác nhận thanh toán"}</p></div>
          <div className="payment-history-state"><strong>{formatPaymentAmount(item.amount)}</strong><span>{paymentLabels[item.status]}</span><span>Xuất bản: {item.status === "paid" ? fulfillmentLabels[item.fulfillmentStatus] : "Chưa bắt đầu"}</span><button type="button" onClick={() => setSelected(item)} aria-label={`Chi tiết giao dịch ${item.orderCode}`}>Xem chi tiết</button></div>
        </article>)}</div>}
      {!loading && history && history.total > 0 && <nav className="payment-history-pagination" aria-label="Phân trang giao dịch"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Trang trước</button><span>Trang {page} / {pages}</span><button type="button" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Trang sau</button></nav>}
      {selected && <Details item={selected} onClose={() => setSelected(null)} />}
    </div>
  </main>;
}
