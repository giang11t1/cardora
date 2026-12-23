"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { partnerSchema, partnerStatusLabels, type Partner } from "@/lib/partner";
import { commissionDataSchema, type CommissionData } from "@/lib/partner-commissions";
import { PartnerCommissions } from "@/components/partner/PartnerCommissions";

const listSchema = z.object({ partners: z.array(partnerSchema), total: z.number().int().nonnegative() });
export function AdminPartners() {
  const { t, locale } = useAppLocale();
  const [data, setData] = useState<z.infer<typeof listSchema> | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Partner | null>(null);
  const [reason, setReason] = useState("");
  const [commissionPartner, setCommissionPartner] = useState<Partner | null>(null);
  const [commissionData, setCommissionData] = useState<CommissionData | undefined>();
  const [commissionLoading, setCommissionLoading] = useState(false);
  const [commissionError, setCommissionError] = useState("");
  const [commissionNotice, setCommissionNotice] = useState("");
  const [rateBps, setRateBps] = useState("");
  const [commissionRevision, setCommissionRevision] = useState(0);
  const [commissionBusy, setCommissionBusy] = useState(false);
  const inFlight = useRef(false);
  const commissionInFlight = useRef(false);
  useEffect(() => {
    if (!commissionPartner) return;
    const controller = new AbortController();
    fetch(`/api/admin/partners/commissions?partnerId=${encodeURIComponent(commissionPartner.id)}`, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const parsed = commissionDataSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error();
      if (!controller.signal.aborted) { setCommissionData(parsed.data); setRateBps(String(parsed.data.rateBps)); setCommissionError(""); }
    }).catch(() => {
      if (!controller.signal.aborted) { setCommissionData(undefined); setCommissionError("Không tải được dữ liệu hoa hồng. Hãy thử lại."); }
    }).finally(() => { if (!controller.signal.aborted) setCommissionLoading(false); });
    return () => controller.abort();
  }, [commissionPartner, commissionRevision]);
  async function saveRate(reset = false) {
    if (!commissionPartner || commissionInFlight.current) return;
    if (!reset && (!/^\d+$/.test(rateBps) || Number(rateBps) > 10000)) { setCommissionError("Nhập tỷ lệ từ 0 đến 10000 điểm cơ bản."); return; }
    commissionInFlight.current = true; setCommissionBusy(true); setCommissionError(""); setCommissionNotice("");
    try {
      const response = await fetch("/api/admin/partners/commissions", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partnerId: commissionPartner.id, rateBps: reset ? null : Number(rateBps) }) });
      if (!response.ok) throw new Error();
      setCommissionNotice(reset ? "Đã khôi phục tỷ lệ mặc định." : "Đã lưu tỷ lệ hoa hồng."); setCommissionLoading(true); setCommissionRevision((value) => value + 1);
    } catch { setCommissionError("Không xác nhận được tỷ lệ hoa hồng. Hãy tải lại và thử lại."); }
    finally { commissionInFlight.current = false; setCommissionBusy(false); }
  }
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/partners?page=${page}`, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Không tải được đơn đối tác. Hãy kiểm tra cấu hình và thử lại.");
      const parsed = listSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("Không tải được đơn đối tác. Hãy kiểm tra cấu hình và thử lại.");
      if (!controller.signal.aborted) { setData(parsed.data); setError(""); }
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError)
        ? failure.message : "Không tải được đơn đối tác. Hãy kiểm tra cấu hình và thử lại.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);
  async function review(action: "approve" | "reject" | "suspend") {
    if (!selected || inFlight.current) return;
    if (action !== "approve" && !reason.trim()) { setError("Nhập lý do từ chối hoặc tạm ngưng."); return; }
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/partners", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partnerId: selected.id, action, reason }) });
      const raw: unknown = await response.json();
      if (!response.ok) throw new Error(raw && typeof raw === "object" && "error" in raw && typeof raw.error === "string" ? raw.error : "Không xác nhận được quyết định. Hãy tải lại hoặc thử lại cùng thao tác.");
      const parsed = raw && typeof raw === "object" && "partner" in raw ? partnerSchema.safeParse(raw.partner) : null;
      if (!parsed?.success) throw new Error("Không xác nhận được quyết định. Hãy tải lại hoặc thử lại cùng thao tác.");
      setSelected(null); setReason(""); setNotice("Đã lưu quyết định đối tác."); setLoading(true); setRevision((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError) && !(failure instanceof SyntaxError)
        ? failure.message : "Không xác nhận được quyết định. Hãy tải lại hoặc thử lại cùng thao tác.");
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <div className="admin-partners" lang={locale}>
    <h1>{t("Đơn đăng ký đối tác")}</h1><p>{t("Xét duyệt Studio bằng quyền quản trị Cardora hiện có.")}</p>
    {loading && <p role="status">{t("Đang kiểm tra đối tác…")}</p>}
    {error && <div className="revenue-error" role="alert"><p>{t(error)}</p><button type="button" className="button button-outline" disabled={busy} onClick={() => { setSelected(null); setLoading(true); setRevision((value) => value + 1); }}>{t("Tải lại")}</button></div>}
    {notice && <p role="status">{t(notice)}</p>}
    {!loading && data?.partners.length === 0 && <p>{t("Chưa có đơn đăng ký đối tác.")}</p>}
    {!loading && data && <div className="admin-partner-list">{data.partners.map((partner) => <article key={partner.id}>
      <div className="admin-partner-title"><h2>{partner.studio_name}</h2><span className={`admin-payment-status status-${partner.status === "active" ? "completed" : partner.status === "pending" ? "pending" : "cancelled"}`}>{t(partnerStatusLabels[partner.status])}</span></div>
      <dl><div><dt>{t("Người liên hệ")}</dt><dd>{partner.contact_name}</dd></div>
        <div><dt>{t("Email liên hệ")}</dt><dd>{partner.contact_email}</dd></div>
        <div><dt>{t("Số điện thoại")}</dt><dd>{partner.contact_phone}</dd></div>
        {partner.website_url && <div><dt>{t("Website")}</dt><dd>{partner.website_url}</dd></div>}
        <div><dt>{t("Ngày đăng ký")}</dt><dd>{new Date(partner.created_at).toLocaleString(locale === "en" ? "en-US" : "vi-VN")}</dd></div>
        <div><dt>{t("Mã giới thiệu")}</dt><dd>{partner.referral_code}</dd></div>
        {partner.approved_at && <div><dt>{t("Đã phê duyệt")}</dt><dd>{partner.approved_at} · {partner.approved_by}</dd></div>}
        {partner.rejected_at && <div><dt>{t("Đã từ chối")}</dt><dd>{partner.rejected_at} · {partner.rejected_by}<br />{partner.rejection_reason}</dd></div>}
        {partner.suspended_at && <div><dt>{t("Đã tạm ngưng")}</dt><dd>{partner.suspended_at} · {partner.suspended_by}<br />{partner.suspension_reason}</dd></div>}
      </dl>
      {["pending", "active"].includes(partner.status) && <button type="button" className="button button-outline" disabled={busy} onClick={() => { setSelected(partner); setReason(""); setError(""); setNotice(""); }}>{t("Xử lý đơn")}</button>}
      <button type="button" className="button button-outline" disabled={commissionBusy} onClick={() => {
        setCommissionPartner(partner); setCommissionData(undefined); setCommissionError(""); setCommissionNotice(""); setCommissionLoading(true);
        setCommissionRevision((value) => value + 1);
      }}>{t("Quản lý hoa hồng")}</button>
    </article>)}</div>}
    {selected && <section className="admin-partner-review" aria-labelledby="partner-review-title">
      <h2 id="partner-review-title">{selected.studio_name}</h2><p>{t("Quyết định có hiệu lực ngay sau khi lưu.")}</p>
      <label>{t("Lý do từ chối hoặc tạm ngưng")}<textarea value={reason} maxLength={1000} disabled={busy} onChange={(event) => setReason(event.target.value)} /></label>
      <div className="admin-partner-actions">
        {selected.status === "pending" ? <><button className="button" disabled={busy} onClick={() => void review("approve")}>{t("Phê duyệt")}</button><button className="button button-outline" disabled={busy} onClick={() => void review("reject")}>{t("Từ chối")}</button></> :
          <button className="button" disabled={busy} onClick={() => void review("suspend")}>{t("Tạm ngưng")}</button>}
        <button className="button button-outline" disabled={busy} onClick={() => setSelected(null)}>{t("Hủy")}</button>
      </div>
    </section>}
    {commissionPartner && <section className="admin-partner-commissions" aria-labelledby="admin-commission-title">
      <h2 id="admin-commission-title">{t("Hoa hồng")}: {commissionPartner.studio_name}</h2>
      <button className="button button-outline" type="button" disabled={commissionBusy} onClick={() => setCommissionPartner(null)}>{t("Đóng")}</button>
      {commissionLoading && <p role="status">{t("Đang tải hoa hồng…")}</p>}
      {commissionError && <p role="alert">{t(commissionError)}</p>}
      {commissionNotice && <p role="status">{t(commissionNotice)}</p>}
      {commissionError && <button type="button" className="button button-outline" disabled={commissionBusy} onClick={() => { setCommissionLoading(true); setCommissionRevision((value) => value + 1); }}>{t("Tải lại")}</button>}
      {commissionData && !commissionLoading && <>
        <form onSubmit={(event) => { event.preventDefault(); void saveRate(); }}>
          <label>{t("Tỷ lệ hoa hồng (điểm cơ bản)")}<input type="number" min="0" max="10000" step="1" required value={rateBps} disabled={commissionBusy} onChange={(event) => setRateBps(event.target.value)} /></label>
          <p>{t("100 điểm cơ bản = 1%. Thay đổi chỉ áp dụng cho giao dịch mới.")}</p>
          <button type="submit" className="button" disabled={commissionBusy}>{t("Lưu tỷ lệ")}</button>
          <button type="button" className="button button-outline" disabled={commissionBusy} onClick={() => void saveRate(true)}>{t("Dùng tỷ lệ mặc định")}</button>
        </form>
        <PartnerCommissions key={commissionPartner.id} data={commissionData} />
      </>}
    </section>}
    {data && <div className="admin-payment-pagination"><button className="button button-outline" disabled={busy || loading || page === 1} onClick={() => { setLoading(true); setPage((value) => value - 1); }}>{t("Trang trước")}</button>
      <span>{page} / {Math.max(1, Math.ceil(data.total / 25))}</span>
      <button className="button button-outline" disabled={busy || loading || page * 25 >= data.total} onClick={() => { setLoading(true); setPage((value) => value + 1); }}>{t("Trang sau")}</button>
    </div>}
  </div>;
}
