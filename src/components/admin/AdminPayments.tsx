"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, Trash2 } from "lucide-react";
import { adminPaymentsSchema, type AdminPayment } from "@/lib/admin-payments";
import { formatPaymentAmount, formatPaymentDate, paymentLabels, fulfillmentLabels, planLabels } from "@/lib/payment-history";
import type { z } from "zod";

type Data = z.infer<typeof adminPaymentsSchema>;

function Details({ item, close }: { item: AdminPayment; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  const fields = [
    ["Mã thanh toán", String(item.code)], ["Khách hàng", item.customer], ["Thiệp", item.invitation],
    ["Gói", planLabels[item.plan]], ["Số tiền", formatPaymentAmount(item.amount)],
    ["Thanh toán", paymentLabels[item.status]], ["Xuất bản", item.status === "paid" ? fulfillmentLabels[item.fulfillment] : "Chưa bắt đầu"],
    ["Ngày tạo", formatPaymentDate(item.createdAt)], ["Ngày thanh toán", item.paidAt ? formatPaymentDate(item.paidAt) : "Chưa xác nhận"],
  ];
  return <dialog ref={ref} className="admin-payment-drawer" aria-labelledby="admin-payment-title" onCancel={(event) => { event.preventDefault(); close(); }}>
    <header><h2 id="admin-payment-title">Chi tiết thanh toán</h2><button type="button" onClick={close} aria-label="Đóng">×</button></header>
    <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p>Chỉ xem thông tin; thanh toán và xuất bản là hai trạng thái riêng biệt.</p>
    <button type="button" onClick={close}>Đóng</button>
  </dialog>;
}

function ArchiveConfirmation({ count, busy, error, confirm, close }: { count: number; busy: boolean; error: string; confirm: () => void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  return <dialog ref={ref} className="admin-archive-dialog" aria-labelledby="archive-title" onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <h2 id="archive-title">Lưu trữ thanh toán?</h2>
    <p>{count === 1 ? "Đơn đã chọn" : `${count} đơn đã chọn`} sẽ được kiểm tra với nhà cung cấp trước khi lưu trữ. Dữ liệu thanh toán và thiệp vẫn được giữ lại; không có khoản hoàn tiền nào được thực hiện.</p>
    {error && <p role="alert">{error}</p>}
    <div><button type="button" disabled={busy} onClick={close}>Hủy</button><button type="button" disabled={busy} onClick={confirm}>{busy ? "Đang kiểm tra và lưu trữ…" : "Xác nhận lưu trữ"}</button></div>
  </dialog>;
}

export function AdminPayments() {
  const [values, setValues] = useState({ q: "", status: "all", fulfillment: "all", plan: "all", from: "", to: "", archived: "active" });
  const [filters, setFilters] = useState(values);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [selected, setSelected] = useState<AdminPayment | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const [confirmCodes, setConfirmCodes] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [success, setSuccess] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError(""); setData(null);
      try {
        const params = new URLSearchParams({ ...filters, page: String(page) });
        const response = await fetch(`/api/admin/payments?${params}`, { cache: "no-store", signal: controller.signal });
        const body: unknown = await response.json();
        if (!response.ok) {
          const message = zError(body);
          throw new Error(message ?? "Không tải được danh sách thanh toán. Hãy thử lại.");
        }
        const parsed = adminPaymentsSchema.safeParse(body);
        if (!parsed.success) throw new Error("Dữ liệu thanh toán không hợp lệ.");
        if (!controller.signal.aborted) {
          const lastPage = Math.max(1, Math.ceil(parsed.data.total / 10));
          if (page > lastPage) { setPage(lastPage); return; }
          setData(parsed.data);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được danh sách thanh toán.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [filters, page, retry]);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 10));
  const candidates = data?.items.filter((item) => item.archiveCandidate).map((item) => item.code) ?? [];
  function showConfirmation(codes: number[]) { setArchiveError(""); setSuccess(""); setConfirmCodes(codes); }
  async function archive() {
    if (!confirmCodes || busy) return;
    setBusy(true); setArchiveError("");
    try {
      const single = confirmCodes.length === 1;
      const response = await fetch(single ? `/api/admin/payments/${confirmCodes[0]}/archive` : "/api/admin/payments/archive", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(single ? {} : { codes: confirmCodes }),
      });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(zError(body) ?? "Không thể lưu trữ thanh toán.");
      setConfirmCodes(null); setChecked([]); setSuccess(`Đã lưu trữ ${confirmCodes.length} thanh toán.`); setRetry((value) => value + 1);
    } catch (failure) { setArchiveError(failure instanceof Error ? failure.message : "Không thể lưu trữ thanh toán."); }
    finally { setBusy(false); }
  }
  return <div className="admin-payments">
    <h1>Thanh toán</h1><p>Tra cứu đơn thanh toán và tiến trình xuất bản.</p>
    <p className="admin-payments-note">Số liệu bao gồm đơn chưa phân loại giao dịch thật hoặc thử nghiệm; không phải báo cáo doanh thu thực.</p>
    {data && <div className="revenue-kpis">
      {([["Tổng đơn", data.summary.total], ["Đã thanh toán", data.summary.paid], ["Chờ thanh toán", data.summary.pending], ["Đã hủy", data.summary.cancelled], ["Hết hạn", data.summary.expired], ["Chờ hoàn tất xuất bản", data.summary.awaiting]] as const).map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div>}
    <p>Tổng quan không bao gồm đơn đã lưu trữ; bộ lọc áp dụng cho danh sách. Ngày lọc theo ngày tạo, giờ Việt Nam.</p>
    <form className="admin-payments-filters" onSubmit={(event) => { event.preventDefault(); setChecked([]); setPage(1); setFilters({ ...values }); }}>
      <label>Mã thanh toán hoặc email<input type="search" maxLength={200} value={values.q} onChange={(e) => setValues({ ...values, q: e.target.value })} /></label>
      <label>Thanh toán<select value={values.status} onChange={(e) => setValues({ ...values, status: e.target.value })}><option value="all">Tất cả</option>{Object.entries(paymentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Xuất bản<select value={values.fulfillment} onChange={(e) => setValues({ ...values, fulfillment: e.target.value })}><option value="all">Tất cả</option>{Object.entries(fulfillmentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Gói<select value={values.plan} onChange={(e) => setValues({ ...values, plan: e.target.value })}><option value="all">Tất cả</option>{Object.entries(planLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Lưu trữ<select value={values.archived} onChange={(e) => setValues({ ...values, archived: e.target.value })}><option value="active">Chưa lưu trữ</option><option value="archived">Đã lưu trữ</option></select></label>
      <label>Từ ngày<input type="date" value={values.from} onChange={(e) => setValues({ ...values, from: e.target.value })} /></label>
      <label>Đến ngày<input type="date" value={values.to} onChange={(e) => setValues({ ...values, to: e.target.value })} /></label>
      <button type="submit">Áp dụng</button>
    </form>
    {success && <p role="status">{success}</p>}
    {loading ? <p role="status">Đang tải thanh toán…</p> : error ? <div className="revenue-error" role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Thử lại</button></div> : data && <>
      {checked.length > 0 && <p><button type="button" onClick={() => showConfirmation(checked)}>Lưu trữ {checked.length} đơn đã chọn</button></p>}
      {data.items.length === 0 ? <p>Không có thanh toán phù hợp.</p> : <div className="revenue-table-wrap"><table><thead><tr><th><input type="checkbox" aria-label="Chọn tất cả đơn có thể lưu trữ trên trang" disabled={!candidates.length} checked={candidates.length > 0 && candidates.every((code) => checked.includes(code))} onChange={(event) => setChecked(event.target.checked ? candidates : [])} /></th><th>Mã</th><th>Khách hàng</th><th>Thiệp</th><th>Gói</th><th>Số tiền</th><th>Thanh toán</th><th>Xuất bản</th><th>Ngày tạo</th><th>Ngày thanh toán</th><th>Thao tác</th></tr></thead><tbody>
        {data.items.map((item) => <tr key={item.code}><td><input type="checkbox" aria-label={`Chọn thanh toán ${item.code}`} disabled={!item.archiveCandidate} checked={checked.includes(item.code)} onChange={(event) => setChecked((current) => event.target.checked ? [...current, item.code] : current.filter((code) => code !== item.code))} /></td><td>{item.code}</td><td>{item.customer}</td><td>{item.invitation}</td><td>{planLabels[item.plan]}</td><td>{formatPaymentAmount(item.amount)}</td><td><span className={`admin-payment-status status-${item.status}`}>{paymentLabels[item.status]}</span></td><td><span className={`admin-payment-status status-${item.status === "paid" ? item.fulfillment : "unstarted"}`}>{item.status === "paid" ? fulfillmentLabels[item.fulfillment] : "Chưa bắt đầu"}</span></td><td>{formatPaymentDate(item.createdAt)}</td><td>{item.paidAt ? formatPaymentDate(item.paidAt) : "—"}</td><td><div className="admin-payment-actions"><button type="button" onClick={() => setSelected(item)} aria-label={`Chi tiết thanh toán ${item.code}`}><Eye size={18} aria-hidden="true" /></button><button type="button" disabled={!item.archiveCandidate} onClick={() => showConfirmation([item.code])} aria-label={`Lưu trữ thanh toán ${item.code}`} title="Lưu trữ"><Trash2 size={18} aria-hidden="true" /></button></div></td></tr>)}
      </tbody></table></div>}
      {(data.total > 0 || page > 1) && <nav className="admin-payment-pagination" aria-label="Phân trang thanh toán"><button disabled={page <= 1} onClick={() => { setChecked([]); setPage((value) => value - 1); }}>Trang trước</button><span>Trang {page} / {pages}</span><button disabled={page >= pages} onClick={() => { setChecked([]); setPage((value) => value + 1); }}>Trang sau</button></nav>}
    </>}
    {selected && <Details item={selected} close={() => setSelected(null)} />}
    {confirmCodes && <ArchiveConfirmation count={confirmCodes.length} busy={busy} error={archiveError} confirm={() => { void archive(); }} close={() => setConfirmCodes(null)} />}
  </div>;
}

function zError(value: unknown) {
  return typeof value === "object" && value !== null && "error" in value && typeof value.error === "string" ? value.error : null;
}
