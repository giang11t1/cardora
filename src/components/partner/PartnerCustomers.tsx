"use client";
import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { CalendarDays, Check, FileHeart, Pencil, Phone, Plus, Search, Share2, UserRound, Users, X } from "lucide-react";
import { templates } from "@/lib/catalog";
import { partnerCustomerSchema, partnerCustomerName, partnerInvitationLinkSchema, partnerCustomerRequestSchema, partnerInventorySchema, type PartnerCustomer } from "@/lib/partner-customers";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { InvitationDashboard } from "@/components/invitations/InvitationDashboard";
import { formatPartnerMoney } from "./PartnerCommissions";
import { PageSkeleton } from "@/components/PageSkeleton";

const dataSchema = partnerInventorySchema.safeExtend({
  customers: z.array(partnerCustomerSchema), links: z.array(partnerInvitationLinkSchema),
});
function CustomerDialog({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { t } = useAppLocale();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  return <dialog ref={dialog} className="partner-customer-dialog" aria-label={title} onCancel={(event) => {
    event.preventDefault(); if (!busy) onClose();
  }}>
    <div className="partner-customer-dialog-heading"><h2>{title}</h2><button type="button" disabled={busy} onClick={onClose} aria-label={t("Đóng")}><X size={20} /></button></div>
    {children}
  </dialog>;
}

export function PartnerCustomers({ invitations = false, ownerId, newCustomerRequest = 0 }: { invitations?: boolean; ownerId: string; newCustomerRequest?: number }) {
  const { t, locale } = useAppLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedCustomer = searchParams.get("customer");
  const newCustomer = searchParams.get("new") === "1";
  const [data, setData] = useState<z.infer<typeof dataSchema> | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [source, setSource] = useState<"all" | "direct" | "referral">("all");
  const [editing, setEditing] = useState<PartnerCustomer | "new" | null>(null);
  const [customerType, setCustomerType] = useState<"wedding" | "reunion">("wedding");
  const [creating, setCreating] = useState<PartnerCustomer | null>(null);
  const [template, setTemplate] = useState(templates[0].slug);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const lastForegroundRefresh = useRef(0);
  const operationId = useRef<string | null>(null);
  const invitationId = useRef<string | null>(null);
  const load = useCallback(async () => {
    const response = await fetch("/api/partner/customers", { cache: "no-store" });
    if (response.status === 401 || response.status === 403) setData(null);
    if (!response.ok) throw new Error("Không tải được khách hàng. Hãy thử lại.");
    const parsed = dataSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error("Không tải được khách hàng. Hãy thử lại.");
    setData(parsed.data);
    setError("");
  }, []);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => { void load().catch(() => { if (active) setError("Không tải được khách hàng. Hãy thử lại."); }); }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [load]);
  useEffect(() => {
    lastForegroundRefresh.current = Date.now();
    const refresh = () => { void load().catch(() => setError("Không tải được khách hàng. Hãy thử lại.")); };
    const foreground = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastForegroundRefresh.current < 30_000) return;
      lastForegroundRefresh.current = Date.now();
      refresh();
    };
    window.addEventListener("focus", foreground);
    window.addEventListener("cardora:publications-updated", refresh);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      window.removeEventListener("focus", foreground);
      window.removeEventListener("cardora:publications-updated", refresh);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [load]);
  useEffect(() => {
    if (!newCustomerRequest) return;
    const timer = setTimeout(() => { operationId.current = null; setError(""); setCustomerType("wedding"); setEditing("new"); }, 0);
    return () => clearTimeout(timer);
  }, [newCustomerRequest]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (invitations || !newCustomer) return;
    const timer = setTimeout(() => { setSource("direct"); setCustomerType("wedding"); setEditing("new"); }, 0);
    return () => clearTimeout(timer);
  }, [invitations, newCustomer]);
  async function save(customer: PartnerCustomer | null, form?: FormData) {
    if (inFlight.current) return;
    if (!operationId.current) operationId.current = crypto.randomUUID();
    const type = customer?.customer_type ?? customerType;
    const parsed = partnerCustomerRequestSchema.safeParse({
      id: customer?.id ?? operationId.current, customerType: type,
      ...(type === "reunion" ? { organizerName: form?.get("organizerName") ?? (customer?.customer_type === "reunion" ? customer.organizer_name : "") }
        : { brideName: form?.get("brideName") ?? customer?.bride_name, groomName: form?.get("groomName") ?? customer?.groom_name,
          weddingDate: form?.get("weddingDate") ?? customer?.wedding_date ?? "" }),
      phone: form?.get("phone") ?? customer?.phone ?? "",
      email: form?.get("email") ?? customer?.email ?? "",
      notes: form?.get("notes") ?? customer?.notes ?? "", archived: customer?.archived ?? false, create: !customer,
    });
    if (!parsed.success) { setError("Kiểm tra thông tin khách hàng."); return; }
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/partner/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      if (!response.ok) throw new Error("Không lưu được khách hàng. Hãy thử lại cùng thao tác.");
      const result = z.object({ customer: partnerCustomerSchema }).parse(await response.json());
      setData((current) => current ? { ...current, customers: [result.customer, ...current.customers.filter((item) => item.id !== result.customer.id)] } : current);
      operationId.current = null; setEditing(null); setNotice("Đã lưu khách hàng."); router.refresh();
      try { await load(); } catch { setError("Đã lưu nhưng không tải lại được khách hàng. Hãy thử lại."); }
    } catch { setError("Không lưu được khách hàng. Hãy thử lại cùng thao tác."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creating || inFlight.current) return;
    if (!invitationId.current) invitationId.current = crypto.randomUUID();
    inFlight.current = true; setBusy(true); setError("");
    try {
      const response = await fetch("/api/partner/invitations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: creating.id, invitationId: invitationId.current, template }) });
      if (!response.ok) throw new Error("Không tạo được thiệp. Hãy thử lại cùng thao tác.");
      const result = z.object({ invitationId: z.literal(invitationId.current) }).parse(await response.json());
      setCreating(null);
      router.push(`/editor/cloud/${result.invitationId}`);
    } catch { setError("Không tạo được thiệp. Hãy thử lại cùng thao tác."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  if (!data) return <div>{error ? <p role="alert">{t(error)} <button onClick={() => { setError(""); void load().catch(() => setError("Không tải được khách hàng. Hãy thử lại.")); }}>{t("Tải lại")}</button></p> : <PageSkeleton compact label="Đang tải khách hàng…" />}</div>;
  if (invitations) return <section className="partner-invitation-management">
    {error && <p className="partner-error" role="alert">{t(error)}</p>}
    <InvitationDashboard ownerId={ownerId} business={{ links: data.links, customers: data.customers,
      customerId: requestedCustomer ?? "", inventory: data }} />
  </section>;
  const customer = editing && editing !== "new" ? editing : null;
  const visible = data.customers.filter((item) => item.archived === archived && [partnerCustomerName(item), item.phone ?? ""]
    .some((value) => value.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))));
  const referrals = data.referrals.filter((item) => !archived && item.id.toLowerCase().includes(search.trim().toLowerCase()));
  const date = (value: string) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));
  return <section className="partner-customer-management">
    {error && !editing && !creating && <p className="partner-error" role="alert">{t(error)}</p>}
    {notice && <p className="partner-customer-toast" role="status"><Check size={18} aria-hidden="true" />{t(notice)}</p>}
    <div className="partner-invitation-metrics" aria-label={t("Thống kê khách hàng")}>
      {([["Tổng khách hàng", data.counts.customers, Users], ["Khách hàng trực tiếp", data.counts.directCustomers, UserRound], ["Khách hàng giới thiệu", data.counts.referredCustomers, Share2]] as const).map(([label, count, Icon]) =>
        <div key={label}><Icon aria-hidden="true" /><div><h2>{t(label)}</h2><strong>{new Intl.NumberFormat(locale).format(count)}</strong></div></div>)}
    </div>
    <div className="partner-invitation-toolbar">
      <div className="partner-invitation-sources" role="group" aria-label={t("Nguồn khách hàng")}>
        {(["all", "direct", "referral"] as const).map((value) => <button key={value} type="button" aria-pressed={source === value} onClick={() => setSource(value)}>
          {t(value === "all" ? "Tất cả" : value === "direct" ? "Trực tiếp" : "Giới thiệu")}</button>)}
      </div>
      <div className="partner-invitation-filters">
        <label className="partner-invitation-search"><Search size={17} aria-hidden="true" /><input aria-label={t("Tìm tên hoặc số điện thoại")} placeholder={t("Tìm tên hoặc số điện thoại")} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label><span className="sr-only">{t("Trạng thái khách hàng")}</span><select aria-label={t("Trạng thái khách hàng")} value={archived ? "archived" : "active"} onChange={(event) => setArchived(event.target.value === "archived")}>
          <option value="active">{t("Đang hoạt động")}</option><option value="archived">{t("Đã lưu trữ")}</option></select></label>
      </div>
    </div>
    {source !== "direct" && referrals.length > 0 && <p className="partner-referral-privacy">{t("Khách hàng giới thiệu giữ tài khoản và thiệp riêng tư. Studio chỉ xem mã giới thiệu ẩn danh và hoa hồng đã ghi nhận.")}</p>}
    {((source === "referral" || !visible.length) && (source === "direct" || !referrals.length)) && <div className="partner-empty-state"><Users size={28} aria-hidden="true" /><h2>{t("Chưa có khách hàng phù hợp.")}</h2><p>{t("Thêm khách hàng hoặc điều chỉnh bộ lọc để bắt đầu.")}</p></div>}
    <div className="partner-customer-list partner-customer-grid">
      {source !== "referral" && visible.map((item) => <article key={item.id}>
        <div className="partner-customer-card-heading"><span className="partner-section-icon"><UserRound size={20} aria-hidden="true" /></span><div><h2>{partnerCustomerName(item)}</h2><span>{t("Khách hàng trực tiếp")}</span></div>
          <button type="button" className="partner-customer-edit" disabled={busy} title={t("Sửa khách hàng")}
            aria-label={`${t("Sửa khách hàng")}: ${partnerCustomerName(item)}`}
            onClick={() => { operationId.current = null; setError(""); setEditing(item); }}><Pencil size={18} aria-hidden="true" /></button>
        </div>
        <div className="partner-customer-details">
          <p><Phone size={16} aria-hidden="true" /><span>{item.phone || t("Chưa có số điện thoại")}</span></p>
          {item.customer_type === "wedding" && <p><CalendarDays size={16} aria-hidden="true" /><span>{item.wedding_date ? date(item.wedding_date) : t("Chưa có ngày cưới")}</span></p>}
          <p><FileHeart size={16} aria-hidden="true" /><span>{t("Số thiệp")}: {data.customerInvitationCounts[item.id] ?? 0}</span></p>
        </div>
        <div className="partner-customer-actions">
          <Link href={`/partner/invitations?customer=${item.id}`}>{t("Xem thiệp")} ({data.customerInvitationCounts[item.id] ?? 0})</Link>
          {!item.archived && templates.some((entry) => (entry.slug === "the-reunion") === (item.customer_type === "reunion")) && <button type="button" disabled={busy} onClick={() => { invitationId.current = null; setTemplate(item.customer_type === "reunion" ? "the-reunion" : templates[0].slug); setError(""); setCreating(item); }}><Plus size={16} aria-hidden="true" />{t("Tạo thiệp cho khách hàng")}</button>}
        </div>
      </article>)}
      {source !== "direct" && referrals.map((item) => <article key={item.id}>
        <div className="partner-customer-card-heading"><span className="partner-section-icon"><Share2 size={20} aria-hidden="true" /></span><div><h2>{t("Khách hàng giới thiệu")} {item.id.slice(0, 8)}</h2><span>{t("Chỉ xem")}</span></div></div>
        <div className="partner-customer-details">
          {item.attributedAt && <p><CalendarDays size={16} aria-hidden="true" />{t("Ngày giới thiệu")}: <time dateTime={item.attributedAt}>{date(item.attributedAt)}</time></p>}
          <p>{t("Doanh số đủ điều kiện")}: {formatPartnerMoney(item.eligibleSales, locale)}</p>
          <p>{t("Hoa hồng đã ghi nhận")}: {formatPartnerMoney(item.earnedCommissions, locale)}</p>
          <p>{t("Đơn hàng được ghi nhận")}: {item.attributedOrders}</p>
        </div>
      </article>)}
    </div>
    {editing && <CustomerDialog title={t(customer ? "Sửa khách hàng" : "Thêm khách hàng")} busy={busy} onClose={() => { setEditing(null); setError(""); }}>
      <form key={customer?.id ?? "new"} onSubmit={(event) => { event.preventDefault(); void save(customer, new FormData(event.currentTarget)); }}>
        <fieldset disabled={busy} className="partner-customer-fields"><div className="partner-form-grid">
          {!customer && <label>{t("Loại khách hàng")}<select value={customerType} onChange={(event) => setCustomerType(event.target.value === "reunion" ? "reunion" : "wedding")}><option value="wedding">{t("Thiệp cưới")}</option><option value="reunion">{t("Họp lớp")}</option></select></label>}
          {(customer?.customer_type ?? customerType) === "reunion"
            ? <label>{t("Người tổ chức hoặc tổ chức")}<input name="organizerName" required maxLength={150} defaultValue={customer?.customer_type === "reunion" ? customer.organizer_name : ""} /></label>
            : <><label>{t("Tên cô dâu")}<input name="brideName" required maxLength={100} defaultValue={customer?.bride_name ?? ""} /></label>
              <label>{t("Tên chú rể")}<input name="groomName" required maxLength={100} defaultValue={customer?.groom_name ?? ""} /></label></>}
          <label>{t("Số điện thoại")}<input name="phone" type="tel" maxLength={32} defaultValue={customer?.phone ?? ""} /></label>
          <label>{t("Email liên hệ")}<input name="email" type="email" maxLength={254} defaultValue={customer?.email ?? ""} /></label>
          {(customer?.customer_type ?? customerType) === "wedding" && <label>{t("Ngày cưới")}<input name="weddingDate" type="date" defaultValue={customer?.wedding_date ?? ""} /></label>}
          <label>{t("Ghi chú")}<textarea name="notes" maxLength={2000} defaultValue={customer?.notes} /></label>
        </div></fieldset>
        {error && <p className="partner-error" role="alert">{t(error)}</p>}
        <div className="partner-dialog-actions"><button type="button" className="partner-action-secondary" disabled={busy} onClick={() => { setEditing(null); setError(""); }}>{t("Hủy")}</button><button className="partner-action-primary" disabled={busy}>{t(busy ? "Đang lưu…" : "Lưu khách hàng")}</button></div>
      </form>
    </CustomerDialog>}
    {creating && <CustomerDialog title={t("Chọn mẫu thiệp")} busy={busy} onClose={() => { setCreating(null); setError(""); }}>
      <form onSubmit={createInvitation}>
        <div className="partner-template-customer"><strong>{partnerCustomerName(creating)}</strong>
          {creating.phone && <span><Phone size={15} aria-hidden="true" />{creating.phone}</span>}
          {creating.wedding_date && <span><CalendarDays size={15} aria-hidden="true" />{date(creating.wedding_date)}</span>}
        </div>
        <fieldset className="partner-template-fieldset" disabled={busy}><legend>{t("Chọn mẫu thiệp")}</legend><div className="partner-template-grid">
          {templates.filter((item) => (item.slug === "the-reunion") === (creating.customer_type === "reunion")).map((item) => <label className="partner-template-option" key={item.slug}><input type="radio" name="template" value={item.slug} checked={template === item.slug} onChange={() => setTemplate(item.slug)} /><span>
            <Image src={item.image} alt="" width={300} height={180} /><strong>{item.name}</strong><small>{t(item.category)}</small><Check size={18} aria-hidden="true" />
          </span></label>)}
        </div></fieldset>
        {error && <p className="partner-error" role="alert">{t(error)}</p>}
        <div className="partner-dialog-actions"><button type="button" className="partner-action-secondary" disabled={busy} onClick={() => { setCreating(null); setError(""); }}>{t("Hủy")}</button><button className="partner-action-primary" disabled={busy}>{t(busy ? "Đang tạo thiệp…" : "Tiếp tục đến trình chỉnh sửa")}</button></div>
      </form>
    </CustomerDialog>}
  </section>;
}
