"use client";

import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { getTemplate, templates } from "@/lib/catalog";
import { invitationAdminListSchema, invitationSourceLabels, paidState, type AdminInvitation } from "@/lib/admin-invitations";
import { formatPaymentAmount, formatPaymentDate, planLabels } from "@/lib/payment-history";
import { publicSiteOrigin } from "@/lib/site-metadata";

type Data = z.infer<typeof invitationAdminListSchema>;
function Drawer({ item, close }: { item: AdminInvitation; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [path, setPath] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => { if (dialog?.open) dialog.close(); }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setPath(null);
    fetch(`/api/admin/invitations/${item.id}/access`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Không kiểm tra được quyền truy cập thiệp.");
        const body: unknown = await response.json();
        if (typeof body !== "object" || body === null || !("path" in body) || !(body.path === null || (typeof body.path === "string" && /^\/w\/[a-z0-9-]+$/.test(body.path)))) throw new Error("Thông tin đường dẫn không hợp lệ.");
        if (!controller.signal.aborted) setPath(body.path);
      }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không kiểm tra được thiệp."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [item.id, retry]);
  useEffect(() => {
    if (!path || item.source !== "payment" || !item.expiresAt) return;
    const delay = Date.parse(item.expiresAt) - Date.now();
    if (delay <= 0) { setPath(null); return; }
    const maxDelay = 2147483647;
    const timer = window.setTimeout(() => delay > maxDelay ? setRetry((value) => value + 1) : setPath(null), Math.min(delay, maxDelay));
    return () => window.clearTimeout(timer);
  }, [item, path]);
  const [copyError, setCopyError] = useState("");
  return <dialog ref={ref} className="admin-payment-drawer" aria-labelledby="invitation-detail-title" onCancel={(event) => { event.preventDefault(); close(); }}>
    <header><h2 id="invitation-detail-title">Chi tiết thiệp</h2><button type="button" onClick={close} aria-label="Đóng">×</button></header>
    <dl>
      <div><dt>Tên thiệp</dt><dd>{item.title}</dd></div><div><dt>Chủ sở hữu</dt><dd>{item.ownerName ?? "Chưa có tên"}<br />{item.ownerEmail ?? "Không có email"}</dd></div>
      <div><dt>Mẫu</dt><dd>{getTemplate(item.template)?.name ?? item.template}</dd></div><div><dt>Trạng thái</dt><dd>{item.status === "published" ? "Đã xuất bản" : "Bản nháp"}</dd></div>
      <div><dt>Nguồn quyền</dt><dd>{invitationSourceLabels[item.source]}</dd></div><div><dt>Gói đã mua</dt><dd>{item.plan ? planLabels[item.plan] : "Không có dữ liệu"}</dd></div>
      <div><dt>Tiền đã xác nhận (chưa phân loại)</dt><dd>{item.amount === null ? "Không có dữ liệu" : formatPaymentAmount(item.amount)}</dd></div>
      <div><dt>Ngày thanh toán</dt><dd>{item.paidAt ? formatPaymentDate(item.paidAt) : "Không có dữ liệu"}</dd></div>
      <div><dt>Quyền trả phí</dt><dd>{paidState(item, Date.now()) === "active" ? "Còn hạn" : paidState(item, Date.now()) === "expired" ? "Hết hạn" : paidState(item, Date.now()) === "revoked" ? "Đã thu hồi" : "Không áp dụng"}</dd></div>
      <div><dt>Ngày tạo</dt><dd>{formatPaymentDate(item.createdAt)}</dd></div><div><dt>Ngày xuất bản</dt><dd>{item.publishedAt ? formatPaymentDate(item.publishedAt) : "Chưa xuất bản"}</dd></div><div><dt>Hết hạn</dt><dd>{item.expiresAt ? formatPaymentDate(item.expiresAt) : "Không áp dụng"}</dd></div>
    </dl>
    {loading ? <p role="status">Đang kiểm tra đường dẫn công khai…</p> : error ? <div role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Thử lại</button></div> : path ? <div><p>{typeof window !== "undefined" ? `${publicSiteOrigin(window.location.origin)}${path}` : path}</p><a href={path} target="_blank" rel="noreferrer">Mở thiệp</a>{" "}<button type="button" onClick={() => { setCopyError(""); void navigator.clipboard.writeText(`${publicSiteOrigin(window.location.origin)}${path}`).catch(() => setCopyError("Không thể sao chép đường dẫn.")); }}>Sao chép liên kết</button>{copyError && <p role="alert">{copyError}</p>}</div> : <p>Thiệp hiện không truy cập công khai.</p>}
    <button type="button" onClick={close}>Đóng</button>
  </dialog>;
}

export function AdminInvitations() {
  const [values, setValues] = useState({ q: "", status: "all", plan: "all", template: "all", source: "all", from: "", to: "" });
  const [filters, setFilters] = useState(values);
  const [page, setPage] = useState(1), [retry, setRetry] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(""), [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AdminInvitation | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setData(null);
    fetch(`/api/admin/invitations?${new URLSearchParams({ ...filters, page: String(page) })}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error("Không tải được danh sách thiệp. Hãy kiểm tra bộ lọc và thử lại."); return invitationAdminListSchema.parse(await response.json()); })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được danh sách."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, page, retry]);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 10));
  return <div className="admin-payments">
    <h1>Thiệp cưới</h1><p>Tra cứu thiệp và quyền xuất bản. Thanh toán chưa được phân loại thật hay thử nghiệm.</p>
    {data && <div className="revenue-kpis">{([["Tổng thiệp", data.summary.total], ["Bản nháp", data.summary.draft], ["Đã xuất bản", data.summary.published], ["Trả phí còn hạn", data.summary.active], ["Trả phí hết hạn", data.summary.expired], ["Xuất bản thử nghiệm", data.summary.development], ["Xuất bản trước đây", data.summary.legacy]] as const).map(([label, count]) => <div key={label}><span>{label}</span><strong>{count}</strong></div>)}</div>}
    <p>Tổng quan tính trên tất cả thiệp; ngày lọc theo ngày tạo, giờ Việt Nam.</p>
    <form className="admin-payments-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setFilters({ ...values }); }}>
      <label>Tên thiệp, email hoặc đường dẫn<input type="search" maxLength={200} value={values.q} onChange={(e) => setValues({ ...values, q: e.target.value })} /></label>
      <label>Xuất bản<select value={values.status} onChange={(e) => setValues({ ...values, status: e.target.value })}><option value="all">Tất cả</option><option value="draft">Bản nháp</option><option value="published">Đã xuất bản</option></select></label>
      <label>Gói<select value={values.plan} onChange={(e) => setValues({ ...values, plan: e.target.value })}><option value="all">Tất cả</option>{Object.entries(planLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      <label>Mẫu<select value={values.template} onChange={(e) => setValues({ ...values, template: e.target.value })}><option value="all">Tất cả</option>{templates.map((item) => <option value={item.slug} key={item.slug}>{item.name}</option>)}</select></label>
      <label>Nguồn quyền<select value={values.source} onChange={(e) => setValues({ ...values, source: e.target.value })}><option value="all">Tất cả</option>{Object.entries(invitationSourceLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      <label>Từ ngày<input type="date" value={values.from} onChange={(e) => setValues({ ...values, from: e.target.value })} /></label><label>Đến ngày<input type="date" value={values.to} onChange={(e) => setValues({ ...values, to: e.target.value })} /></label><button type="submit">Áp dụng</button>
    </form>
    {loading ? <p role="status">Đang tải thiệp…</p> : error ? <div className="revenue-error" role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Thử lại</button></div> : data && <>
      {data.items.length === 0 ? <p>Không có thiệp phù hợp.</p> : <div className="revenue-table-wrap"><table><thead><tr><th>Tên thiệp</th><th>Khách hàng</th><th>Mẫu</th><th>Gói đã mua</th><th>Xuất bản</th><th>Nguồn quyền</th><th>Ngày tạo</th><th>Ngày xuất bản</th><th>Hết hạn</th><th>Chi tiết</th></tr></thead><tbody>
        {data.items.map((item) => <tr key={item.id}><td>{item.title}</td><td>{item.ownerName ?? "Chưa có tên"}<br />{item.ownerEmail ?? "Không có email"}</td><td>{getTemplate(item.template)?.name ?? item.template}</td><td>{item.plan ? planLabels[item.plan] : "—"}</td><td>{item.status === "published" ? "Đã xuất bản" : "Bản nháp"}</td><td>{invitationSourceLabels[item.source]}</td><td>{formatPaymentDate(item.createdAt)}</td><td>{item.publishedAt ? formatPaymentDate(item.publishedAt) : "—"}</td><td>{item.expiresAt ? formatPaymentDate(item.expiresAt) : "—"}</td><td><button type="button" onClick={() => setSelected(item)} aria-label={`Chi tiết thiệp ${item.title}`}>Xem</button></td></tr>)}
      </tbody></table></div>}
      {(data.total > 0 || page > 1) && <nav className="admin-payment-pagination" aria-label="Phân trang thiệp"><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Trang trước</button><span>Trang {page} / {pages}</span><button disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Trang sau</button></nav>}
    </>}
    {selected && <Drawer item={selected} close={() => setSelected(null)} />}
  </div>;
}
