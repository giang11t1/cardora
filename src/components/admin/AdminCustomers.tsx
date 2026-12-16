"use client";

import { useEffect, useRef, useState } from "react";
import { customerDetailSchema, customerListSchema } from "@/lib/admin-customers";
import { formatPaymentAmount, formatPaymentDate, paymentLabels, planLabels } from "@/lib/payment-history";
import type { z } from "zod";

type Data = z.infer<typeof customerListSchema>;
type Detail = z.infer<typeof customerDetailSchema>;
const message = (value: unknown) => typeof value === "object" && value !== null && "error" in value && typeof value.error === "string" ? value.error : "Không tải được dữ liệu. Hãy thử lại.";

function CustomerDrawer({ id, close }: { id: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => { if (dialog?.open) dialog.close(); }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError(""); setDetail(null);
    fetch(`/api/admin/customers/${encodeURIComponent(id)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { const body: unknown = await response.json(); if (!response.ok) throw new Error(message(body)); return customerDetailSchema.parse(body); })
      .then((result) => { if (!controller.signal.aborted) setDetail(result); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được thông tin."); });
    return () => controller.abort();
  }, [id, retry]);
  return <dialog ref={ref} className="admin-payment-drawer" aria-labelledby="customer-detail-title" onCancel={(event) => { event.preventDefault(); close(); }}>
    <header><h2 id="customer-detail-title">Chi tiết khách hàng</h2><button type="button" onClick={close} aria-label="Đóng">×</button></header>
    {error ? <div role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Thử lại</button></div> : !detail ? <p role="status">Đang tải thông tin…</p> : <>
      <h3>Tài khoản</h3><dl><div><dt>Tên</dt><dd>{detail.customer.name ?? "Chưa có"}</dd></div><div><dt>Email</dt><dd>{detail.customer.email ?? "Chưa có"}</dd></div><div><dt>Đăng ký</dt><dd>{formatPaymentDate(detail.customer.registeredAt)}</dd></div><div><dt>Đăng nhập gần nhất</dt><dd>{detail.customer.lastSignIn ? formatPaymentDate(detail.customer.lastSignIn) : "Chưa có"}</dd></div></dl>
      <h3>Thiệp</h3>{detail.invitations.length ? <ul>{detail.invitations.map((item) => <li key={item.id}>{item.title} — {item.status === "draft" ? "Bản nháp" : "Đã xuất bản"}</li>)}</ul> : <p>Chưa có thiệp.</p>}
      <h3>Lịch sử thanh toán</h3><p>Khoản đã xác nhận chưa phân loại là thật hay thử nghiệm.</p>{detail.payments.length ? <ul>{detail.payments.map((item) => <li key={item.code}>Mã {item.code} · {planLabels[item.plan]} · {formatPaymentAmount(item.amount)} · {paymentLabels[item.status]}{item.paidAt && ` · ${formatPaymentDate(item.paidAt)}`}</li>)}</ul> : <p>Chưa có thanh toán.</p>}
      <h3>Quyền xuất bản trả phí</h3>{detail.entitlements.length ? <ul>{detail.entitlements.map((item) => <li key={item.invitationId}>{detail.invitations.find((invitation) => invitation.id === item.invitationId)?.title ?? "Thiệp không khả dụng"} · {item.plan} · {item.status === "revoked" ? "Đã thu hồi" : item.status === "expired" || Date.parse(item.expiresAt) <= Date.now() ? "Hết hạn" : "Đang hoạt động"} · Hết hạn {formatPaymentDate(item.expiresAt)}</li>)}</ul> : <p>Chưa có quyền trả phí.</p>}
    </>}
    <button type="button" onClick={close}>Đóng</button>
  </dialog>;
}

export function AdminCustomers() {
  const [values, setValues] = useState({ q: "", status: "all", from: "", to: "" });
  const [filters, setFilters] = useState(values);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setData(null);
    fetch(`/api/admin/customers?${new URLSearchParams({ ...filters, page: String(page) })}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { const body: unknown = await response.json(); if (!response.ok) throw new Error(message(body)); return customerListSchema.parse(body); })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được dữ liệu."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, page, retry]);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 10));
  return <div className="admin-payments">
    <h1>Khách hàng</h1><p>Tra cứu tài khoản, thiệp và các khoản thanh toán đã xác nhận.</p>
    <p className="admin-payments-note">Thanh toán chưa được phân loại là giao dịch thật hay thử nghiệm; không phải doanh thu thực.</p>
    {data && <div className="revenue-kpis">{([["Tổng khách hàng", data.summary.total], ["Đăng ký trong 30 ngày", data.summary.recent], ["Có thanh toán đã xác nhận", data.summary.paid], ["Chưa có thanh toán đã xác nhận", data.summary.unpaid]] as const).map(([label, count]) => <div key={label}><span>{label}</span><strong>{count}</strong></div>)}</div>}
    <p>Tổng quan tính trên tất cả tài khoản. Ngày đăng ký theo giờ Việt Nam.</p>
    <form className="admin-payments-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setFilters({ ...values }); }}>
      <label>Tên hoặc email<input type="search" maxLength={200} value={values.q} onChange={(event) => setValues({ ...values, q: event.target.value })} /></label>
      <label>Thanh toán<select value={values.status} onChange={(event) => setValues({ ...values, status: event.target.value })}><option value="all">Tất cả</option><option value="paid">Đã xác nhận</option><option value="unpaid">Chưa xác nhận</option></select></label>
      <label>Đăng ký từ ngày<input type="date" value={values.from} onChange={(event) => setValues({ ...values, from: event.target.value })} /></label>
      <label>Đến ngày<input type="date" value={values.to} onChange={(event) => setValues({ ...values, to: event.target.value })} /></label>
      <button type="submit">Áp dụng</button>
    </form>
    {loading ? <p role="status">Đang tải khách hàng…</p> : error ? <div className="revenue-error" role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Thử lại</button></div> : data && <>
      {data.items.length === 0 ? <p>Không có khách hàng phù hợp.</p> : <div className="revenue-table-wrap"><table><thead><tr><th>Tên</th><th>Email</th><th>Đăng ký</th><th>Đăng nhập gần nhất</th><th>Tổng thiệp</th><th>Bản nháp</th><th>Đã xuất bản</th><th>Đơn đã xác nhận</th><th>Tiền đã xác nhận (chưa phân loại)</th><th>Chi tiết</th></tr></thead><tbody>
        {data.items.map((item) => <tr key={item.id}><td>{item.name ?? "Chưa có"}</td><td>{item.email ?? "Chưa có"}</td><td>{formatPaymentDate(item.registeredAt)}</td><td>{item.lastSignIn ? formatPaymentDate(item.lastSignIn) : "Chưa có"}</td><td>{item.invitations}</td><td>{item.drafts}</td><td>{item.published}</td><td>{item.paidCount}</td><td>{formatPaymentAmount(item.paidAmount)}</td><td><button type="button" onClick={() => setSelected(item.id)} aria-label={`Chi tiết khách hàng ${item.email ?? item.id}`}>Xem</button></td></tr>)}
      </tbody></table></div>}
      {(data.total > 0 || page > 1) && <nav className="admin-payment-pagination" aria-label="Phân trang khách hàng"><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Trang trước</button><span>Trang {page} / {pages}</span><button disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Trang sau</button></nav>}
    </>}
    {selected && <CustomerDrawer id={selected} close={() => setSelected(null)} />}
  </div>;
}
