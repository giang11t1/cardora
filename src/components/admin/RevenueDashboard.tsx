"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { formatPaymentAmount, formatPaymentDate, fulfillmentLabels, paymentLabels, planLabels } from "@/lib/payment-history";

const plan = z.object({ amount: z.number(), count: z.number() });
const schema = z.object({
  verifiedAmount: z.number(), verifiedCount: z.number(), customers: z.number(), published: z.number(),
  pending: z.number(), awaitingFulfillment: z.number(), activePaid: z.number(), expiredPaid: z.number(),
  plans: z.object({ basic: plan, premium: plan, luxury: plan }),
  daily: z.array(z.object({ date: z.string(), amount: z.number(), count: z.number() })),
  recent: z.array(z.object({
    code: z.number(), customer: z.string(), plan: z.enum(["basic", "premium", "luxury"]),
    amount: z.number(), status: z.enum(["pending", "paid", "cancelled", "expired", "failed"]),
    fulfillment: z.enum(["pending", "processing", "completed", "failed"]), paidAt: z.string().nullable(),
  })),
  revenueClassification: z.literal("unavailable"),
});
type Data = z.infer<typeof schema>;

export function RevenueDashboard() {
  const [period, setPeriod] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if (period === "custom" && (!custom.from || !custom.to)) {
      setLoading(false); setData(null);
      return () => controller.abort();
    }
    async function load() {
      setLoading(true); setError(""); setData(null);
      try {
        const params = new URLSearchParams({ period });
        if (period === "custom") { params.set("from", custom.from); params.set("to", custom.to); }
        const response = await fetch(`/api/admin/dashboard?${params}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 400 ? "Khoảng ngày không hợp lệ (tối đa 367 ngày)." : "Không tải được dữ liệu tổng quan. Hãy thử lại.");
        const parsed = schema.safeParse(await response.json());
        if (!parsed.success) throw new Error("Dữ liệu tổng quan không hợp lệ. Hãy thử lại.");
        if (!controller.signal.aborted) setData(parsed.data);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được dữ liệu tổng quan.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [period, custom, retry]);

  const buckets = new Map<string, { date: string; amount: number; count: number }>();
  const monthly = (data?.daily.length ?? 0) > 62;
  for (const day of data?.daily ?? []) {
    const date = monthly ? day.date.slice(0, 7) : day.date;
    const bucket = buckets.get(date) ?? { date, amount: 0, count: 0 };
    bucket.amount += day.amount; bucket.count += day.count; buckets.set(date, bucket);
  }
  const bars = [...buckets.values()];
  const maximum = Math.max(1, ...bars.map((bar) => bar.amount));
  return <div className="revenue-dashboard">
    <header><h1>Tổng quan</h1><p>Theo dõi thanh toán đã xác nhận và tình trạng vận hành.</p></header>
    <div className="revenue-warning" role="note"><strong>Doanh thu thực chưa xác định</strong><p>Đơn thanh toán hiện không lưu thông tin phân biệt giao dịch thật và thử nghiệm. Các số tiền và số đơn đã xác nhận bên dưới có thể bao gồm giao dịch thử; không dùng làm doanh thu thực.</p></div>
    <section className="revenue-filters" aria-label="Khoảng thời gian">
      <label>Khoảng thời gian<select value={period} onChange={(event) => { setPeriod(event.target.value); setError(""); }}><option value="today">Hôm nay</option><option value="7d">7 ngày</option><option value="30d">30 ngày</option><option value="month">Tháng này</option><option value="all">Toàn thời gian</option><option value="custom">Tùy chọn</option></select></label>
      {period === "custom" && <form onSubmit={(event) => { event.preventDefault(); setCustom({ from, to }); }}><label>Từ ngày<input required type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>Đến ngày<input required type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button>Áp dụng</button></form>}
    </section>
    {loading ? <p role="status">Đang tải dữ liệu tổng quan…</p> : error ? <div role="alert" className="revenue-error">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Thử lại</button></div> : !data ? <p>Chọn khoảng ngày để xem số liệu.</p> : <>
      <div className="revenue-kpis">
        <div><span>Doanh thu thực</span><strong>Chưa xác định</strong><small>Không thể loại giao dịch thử</small></div>
        <div><span>Tiền đã xác nhận*</span><strong>{formatPaymentAmount(data.verifiedAmount)}</strong><small>Trong khoảng đã chọn</small></div>
        <div><span>Thanh toán thành công*</span><strong>{data.verifiedCount}</strong><small>Trong khoảng đã chọn</small></div>
        <div><span>Khách hàng đăng ký</span><strong>{data.customers}</strong><small>Tất cả tài khoản</small></div>
        <div><span>Thiệp đã xuất bản</span><strong>{data.published}</strong><small>Trạng thái hiện tại</small></div>
        <div><span>Thiệp trả phí còn hạn</span><strong>{data.activePaid}</strong><small>Quyền thanh toán đang hoạt động</small></div>
        <div><span>Thiệp trả phí hết hạn</span><strong>{data.expiredPaid}</strong><small>Theo thời hạn quyền thanh toán</small></div>
        <div><span>Chờ thanh toán</span><strong>{data.pending}</strong><small>Đơn hiện tại</small></div>
        <div><span>Đã trả tiền, chờ xử lý</span><strong>{data.awaitingFulfillment}</strong><small>Chưa hoàn tất xuất bản</small></div>
      </div>
      <section className="revenue-section"><h2>Thanh toán đã xác nhận*</h2><p>* Chưa phân biệt được giao dịch thật và thử nghiệm. Ngày theo giờ Việt Nam.</p>
        {bars.length === 0 ? <p>Không có thanh toán được xác nhận trong khoảng này.</p> : <div className="revenue-chart" role="img" aria-label={`Biểu đồ tiền đã xác nhận theo ${monthly ? "tháng" : "ngày"}`}><div className="revenue-bars">{bars.map((bar) => <div className="revenue-bar-item" key={bar.date} title={`${bar.date}: ${formatPaymentAmount(bar.amount)}, ${bar.count} đơn`}><div className="revenue-bar" style={{ height: `${Math.max(3, bar.amount / maximum * 100)}%` }} /><span>{bar.date}</span></div>)}</div></div>}
      </section>
      <section className="revenue-section"><h2>Theo gói*</h2><div className="revenue-plans">{(["basic", "premium", "luxury"] as const).map((key) => <div key={key}><h3>{planLabels[key]}</h3><strong>{formatPaymentAmount(data.plans[key].amount)}</strong><span>{data.plans[key].count} đơn đã xác nhận</span></div>)}</div></section>
      <section className="revenue-section"><h2>Giao dịch gần đây</h2><p>Đơn đã thanh toán theo khoảng ngày; các đơn chưa thanh toán hiển thị theo trạng thái hiện tại.</p>
        {data.recent.length === 0 ? <p>Chưa có giao dịch phù hợp.</p> : <div className="revenue-table-wrap"><table><thead><tr><th>Mã thanh toán</th><th>Khách hàng</th><th>Gói</th><th>Số tiền</th><th>Thanh toán</th><th>Xuất bản</th><th>Ngày thanh toán</th></tr></thead><tbody>{data.recent.map((row) => <tr key={row.code}><td>{row.code}</td><td>{row.customer}</td><td>{planLabels[row.plan]}</td><td>{formatPaymentAmount(row.amount)}</td><td>{paymentLabels[row.status]}</td><td>{row.status === "paid" ? fulfillmentLabels[row.fulfillment] : "Chưa bắt đầu"}</td><td>{row.paidAt ? formatPaymentDate(row.paidAt) : "—"}</td></tr>)}</tbody></table></div>}
      </section>
    </>}
  </div>;
}
