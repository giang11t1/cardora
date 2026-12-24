"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, Check, Copy, ExternalLink, FileDown, FileText, Layers3, MoreHorizontal, Plus, Search, Send, Users, LockKeyhole, Share2 } from "lucide-react";
import { getTemplate } from "@/lib/catalog";
import { browserSupabase } from "@/lib/supabase/browser";
import { lifecycleDisplay } from "@/lib/invitation-lifecycle";
import { imageSourceSchema } from "@/lib/wedding-modules";
import { localImageRepository } from "@/lib/wedding-images";
import { invitationDisplayName } from "@/lib/invitation-display";
import { currentDashboardCache, dashboardCache, invalidateInvitationDashboard, refreshInvitationDashboard, subscribeDashboard, updateDashboardInvitation, type DashboardInvitation } from "@/lib/invitation-dashboard-cache";
import { PageSkeleton } from "@/components/PageSkeleton";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { localeLanguage } from "@/lib/i18n/translate";
import { publicationCover, publicationState, publicationValidity } from "@/lib/invitation-dashboard-publications";
import { publicationAllowsGuestManagement } from "@/lib/guest-publication-selection";
import { PublicationStats } from "./PublicationList";
import type { PartnerInventory } from "@/lib/partner-customers";
import { publicSiteOrigin } from "@/lib/site-metadata";

type Invitation = DashboardInvitation;
type BusinessScope = { links: { invitation_id: string; customer_id: string }[]; customers: { id: string; bride_name: string; groom_name: string }[]; customerId?: string; inventory?: PartnerInventory };

function CopyPublicationLink({ slug }: { slug: string }) {
  const { t } = useAppLocale();
  const [feedback, setFeedback] = useState<"success" | "error" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequence = useRef(0);
  useEffect(() => () => { sequence.current++; if (timer.current) clearTimeout(timer.current); }, []);
  async function copy() {
    const current = ++sequence.current;
    if (timer.current) clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(`${publicSiteOrigin(window.location.origin)}/w/${slug}`);
      if (sequence.current === current) setFeedback("success");
    } catch {
      if (sequence.current === current) setFeedback("error");
    }
    if (sequence.current === current) timer.current = setTimeout(() => setFeedback(null), 2500);
  }
  return <div className="publication-copy">
    <button type="button" onClick={() => void copy()}>
      {feedback === "success" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      {t(feedback === "success" ? "Đã sao chép" : "Sao chép liên kết")}
    </button>
    {feedback && <span className={`publication-copy-toast ${feedback === "error" ? "is-error" : ""}`} role={feedback === "error" ? "alert" : "status"}>
      {feedback === "success" && <Check size={15} aria-hidden="true" />}
      {t(feedback === "success" ? "Đã sao chép liên kết thiệp!" : "Không sao chép được liên kết. Hãy thử lại.")}
    </span>}
  </div>;
}

function CoverImage({ source, fallback, name }: { source?: string; fallback: string; name: string }) {
  const { t } = useAppLocale();
  const [local, setLocal] = useState<{ source: string; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let url = "";
    if (source?.startsWith("local-image:") && imageSourceSchema.safeParse(source).success) {
      void localImageRepository.read(source).then((blob) => {
        if (active) { url = URL.createObjectURL(blob); setLocal({ source, url }); }
      }).catch(() => { if (active) setFailed(true); });
    }
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [source]);
  const safe = source && (imageSourceSchema.safeParse(source).success
    || /^\/api\/public-invitation-asset\?path=[0-9a-f%-]+\.(jpg|png|webp)&publication_id=[0-9a-f-]{36}$/i.test(source)) ? source : undefined;
  const resolved = safe?.startsWith("local-image:") ? local?.source === safe ? local.url : undefined : safe;
  return <div className="invitation-card-image" role="img" aria-label={`${t("Ảnh bìa")} ${name}`} style={{ backgroundImage: `url("${fallback}")` }}>
    {resolved && !failed && <Image src={resolved} alt="" width={400} height={240} unoptimized onError={() => setFailed(true)} />}
  </div>;
}

export function InvitationDashboard({ ownerId, business }: { ownerId: string; business?: BusinessScope }) {
  const { t, locale } = useAppLocale();
  const workspace = !!business?.inventory;
  const [source, setSource] = useState<"all" | "direct" | "referral">("all");
  const [customerFilter, setCustomerFilter] = useState(business?.customerId ?? "");
  const [initial] = useState(() => typeof window === "undefined" ? null : dashboardCache(ownerId));
  const [data, setData] = useState(() => initial?.data ?? null);
  const included = (id: string) => business ? business.links.some((link) => link.invitation_id === id)
    : !(data?.items.find((item) => item.id === id)?.partner_invitations?.length);
  const items = (data?.items ?? []).filter((item) => included(item.id));
  const lifecycle = data?.lifecycle ?? [];
  const publications = (data?.publications ?? []).filter((item) => included(item.invitation_id));
  const [now, setNow] = useState(() => initial?.data ? initial.data.serverTime + performance.now() - initial.data.receivedAt : Date.now());
  const [loading, setLoading] = useState(() => !initial?.data);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "draft" | "published" | "expired">(() => workspace ? "all" : initial?.view.filter ?? "all");
  const [search, setSearch] = useState(() => workspace ? "" : initial?.view.search ?? "");
  const [sort, setSort] = useState<"updated" | "created" | "name">(() => workspace ? "updated" : initial?.view.sort ?? "updated");
  const [menu, setMenu] = useState<string | null>(null);
  const lastForegroundRefresh = useRef(0);
  const load = useCallback(async () => {
    const entry = currentDashboardCache(ownerId);
    if (!entry) return;
    if (!entry.data) setLoading(true);
    setError("");
    try {
      await refreshInvitationDashboard(entry);
    } catch (failure) {
      if (currentDashboardCache(ownerId) === entry) setError(failure instanceof Error ? failure.message : "Không tải được danh sách thiệp. Hãy thử lại.");
    } finally { if (currentDashboardCache(ownerId) === entry) setLoading(false); }
  }, [ownerId]);

  useEffect(() => {
    const entry = dashboardCache(ownerId);
    const unsubscribe = subscribeDashboard(() => {
      if (currentDashboardCache(ownerId) !== entry) {
        setData(null);
        setLoading(false);
        setError("Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.");
      } else {
        setData(entry.data);
        if (entry.dirty && !entry.request) void load();
      }
    });
    const timer = window.setTimeout(() => { invalidateInvitationDashboard(ownerId); void load(); }, 0);
    const savedScroll = entry.data ? entry.view.scrollY : 0;
    const scrollFrame = savedScroll ? requestAnimationFrame(() => window.scrollTo({ top: savedScroll, behavior: "instant" })) : undefined;
    const rememberScroll = () => { entry.view.scrollY = window.scrollY; };
    window.addEventListener("scroll", rememberScroll, { passive: true });
    return () => { window.clearTimeout(timer); if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame); window.removeEventListener("scroll", rememberScroll); unsubscribe(); };
  }, [load, ownerId]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (data) setNow(data.serverTime + performance.now() - data.receivedAt);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [data]);
  useEffect(() => {
    lastForegroundRefresh.current = Date.now();
    const refresh = () => { invalidateInvitationDashboard(ownerId); void load(); };
    const foreground = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastForegroundRefresh.current < 30_000) return;
      lastForegroundRefresh.current = Date.now();
      refresh();
    };
    window.addEventListener("cardora:publications-updated", refresh);
    window.addEventListener("focus", foreground);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      window.removeEventListener("cardora:publications-updated", refresh);
      window.removeEventListener("focus", foreground);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [load, ownerId]);

  async function mutate(item: Invitation, action: "rename" | "delete") {
    if (busy) return;
    const nextTitle = title.trim();
    if (action === "rename" && (!nextTitle || nextTitle.length > 200)) {
      setError("Tên thiệp cần từ 1 đến 200 ký tự.");
      return;
    }
    const client = browserSupabase();
    if (!client) { setError("Dịch vụ tài khoản chưa được cấu hình."); return; }
    setBusy(item.id);
    setError("");
    try {
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || user?.id !== ownerId) throw new Error("Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.");
      const query = client.from("invitations");
      const result = action === "rename"
        ? await query.update({ title: nextTitle }).eq("owner_id", ownerId).eq("id", item.id).eq("updated_at", item.updated_at).select("id, title, template_id, status, wedding_slug, updated_at").maybeSingle()
        : await query.delete().eq("owner_id", ownerId).eq("id", item.id).eq("updated_at", item.updated_at).select("id").maybeSingle();
      if (result.error) throw new Error("Không thể cập nhật thiệp. Hãy thử lại.");
      if (!result.data) throw new Error("Thiệp đã thay đổi hoặc không còn tồn tại. Hãy tải lại danh sách.");
      setEditing(null);
      setDeleting(null);
      if (action === "delete") updateDashboardInvitation(ownerId, item.id, null);
      else if ("updated_at" in result.data && typeof result.data.updated_at === "string") updateDashboardInvitation(ownerId, item.id, { title: nextTitle, updatedAt: result.data.updated_at });
      else invalidateInvitationDashboard(ownerId);
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể cập nhật thiệp. Hãy thử lại.");
    } finally { setBusy(null); }
  }

  const records = [
    ...items.filter((item) => item.status === "draft" && item.explicitly_saved
      && !publications.some((publication) => publication.invitation_id === item.id)).map((item) => ({
      kind: "draft" as const, item, name: invitationDisplayName(item.content, item.title),
      title: item.title, template: item.template_id, updated: item.updated_at, created: item.created_at ?? item.updated_at,
      category: "draft" as const,
    })),
    ...publications.map((item) => {
      const state = publicationState(item, now);
      return { kind: "publication" as const, item,
        name: [item.bride_name, item.groom_name].filter(Boolean).join(" & ") || item.published_snapshot.title,
        title: item.published_snapshot.title, template: item.template_id, updated: item.updated_at, created: item.created_at,
        category: state.expired ? "expired" as const : state.active ? "published" as const : "unavailable" as const };
    }),
    ...(business?.inventory?.referredInvitations ?? []).map((item) => ({
      kind: "referral" as const, item, name: item.id, title: item.plan, template: "",
      updated: item.purchasedAt, created: item.purchasedAt,
      category: item.status === "expired" ? "expired" as const : item.status === "published" ? "published" as const : "unavailable" as const,
    })),
  ];
  const matches = (item: typeof records[number], value: typeof filter) => value === "all" || item.category === value;
  const visible = records.filter((item) =>
    (source === "all" || (source === "referral") === (item.kind === "referral"))
    && (!customerFilter || (item.kind !== "referral" && business?.links.some((link) =>
      link.invitation_id === (item.kind === "draft" ? item.item.id : item.item.invitation_id) && link.customer_id === customerFilter)))
    && matches(item, filter) && [item.name, item.title, getTemplate(item.template)?.name ?? item.template,
      item.kind === "publication" ? item.item.slug : ""].some((value) => value.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale))))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, locale) : Date.parse(sort === "created" ? b.created : b.updated) - Date.parse(sort === "created" ? a.created : a.updated));
  const groups = [["all", "Tất cả", Layers3], ["draft", "Bản nháp", FileText], ["published", "Đã xuất bản", Send], ["expired", "Hết hạn", CalendarClock]] as const;
  const Container = business ? "div" : "main";
  const customerName = (id: string) => {
    const link = business?.links.find((item) => item.invitation_id === id);
    const customer = business?.customers.find((item) => item.id === link?.customer_id);
    return customer ? `${customer.bride_name} & ${customer.groom_name}` : "";
  };
  return <Container id={business ? undefined : "main-content"} className={`invitation-dashboard${workspace ? " partner-invitation-dashboard" : ""}`}>
    <div className="invitation-dashboard-inner">
      {workspace && business?.inventory ? <>
        <div className="partner-invitation-metrics" aria-label={t("Thống kê thiệp")}>
          {([["Tổng số thiệp", business.inventory.counts.invitations, Layers3],
            ["Thiệp trực tiếp", business.inventory.counts.directInvitations, FileText],
            ["Thiệp giới thiệu", business.inventory.counts.referredInvitations, Share2]] as const).map(([label, value, Icon]) =>
            <div key={label}><Icon size={22} aria-hidden="true" /><div><h2>{t(label)}</h2><strong>{new Intl.NumberFormat(locale).format(value)}</strong></div></div>)}
        </div>
        <div className="partner-invitation-toolbar">
          <div className="partner-invitation-sources" role="group" aria-label={t("Nguồn thiệp")}>
            {(["all", "direct", "referral"] as const).map((value) => <button type="button" key={value} aria-pressed={source === value}
              onClick={() => { setSource(value); setCustomerFilter(""); if (value === "referral" && filter === "draft") setFilter("all"); }}>
              {t(value === "all" ? "Tất cả" : value === "direct" ? "Trực tiếp" : "Giới thiệu")}</button>)}
          </div>
          <div className="partner-invitation-filters">
            <label className="partner-invitation-search"><Search size={17} aria-hidden="true" /><input aria-label={t("Tìm thiệp")}
              placeholder={t(source === "referral" ? "Tìm mã thiệp hoặc gói" : "Tìm tên, mẫu hoặc mã thiệp")} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            {source !== "referral" && <label><span className="sr-only">{t("Lọc theo khách hàng")}</span>
              <select aria-label={t("Lọc theo khách hàng")} value={customerFilter} onChange={(event) => setCustomerFilter(event.target.value)}>
                <option value="">{t("Tất cả khách hàng trực tiếp")}</option>{business.customers.map((customer) =>
                  <option key={customer.id} value={customer.id}>{customer.bride_name} &amp; {customer.groom_name}</option>)}
              </select></label>}
            <label><span className="sr-only">{t("Trạng thái thiệp")}</span><select aria-label={t("Trạng thái thiệp")} value={filter}
              onChange={(event) => setFilter(event.target.value as typeof filter)}>
              {groups.filter(([value]) => source !== "referral" || value !== "draft").map(([value, label]) =>
                <option key={value} value={value}>{t(label)}</option>)}
            </select></label>
            <label><span className="sr-only">{t("Sắp xếp thiệp")}</span><select aria-label={t("Sắp xếp thiệp")} value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
              <option value="updated">{t("Cập nhật gần đây")}</option><option value="created">{t("Tạo gần đây")}</option><option value="name">{t("Tên thiệp")}</option>
            </select></label>
          </div>
        </div>
        <p className="partner-invitation-note">{t("Mỗi bản xuất bản được tính một thiệp. Bản nháp gốc vẫn có thể chỉnh sửa và không được tính thêm.")}</p>
      </> : <>
      <header className="invitation-dashboard-heading"><div>{!business && <h1>{t("Thiệp của tôi")}</h1>}<p>{t(business ? "Thiệp được tạo cho khách hàng đối tác." : "Những tấm thiệp được lưu trong tài khoản của bạn.")}</p></div><Link className="button" href={business ? "/partner/customers" : "/templates"}><Plus size={17} /> {t("Tạo thiệp")}</Link></header>
      <div className="invitation-dashboard-stats" aria-label={t("Thống kê thiệp")}>
        {groups.map(([value, label, Icon]) => <div key={value}><Icon size={20} aria-hidden="true" /><span>{t(label)}<strong>{loading ? "—" : records.filter((item) => matches(item, value)).length}</strong></span></div>)}
      </div>
      </>}
      {!workspace && <div className="invitation-dashboard-toolbar">
        <div className="invitation-dashboard-tabs" role="group" aria-label={t("Lọc thiệp")}>
          {groups.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => { dashboardCache(ownerId).view.filter = value; setFilter(value); }}>{t(label)}</button>)}
        </div>
        <div className="invitation-dashboard-filters"><label className="invitation-dashboard-search"><Search size={16} aria-hidden="true" /><input aria-label={t("Tìm theo tên thiệp")} placeholder={t("Tìm tên thiệp")} value={search} onChange={(event) => { dashboardCache(ownerId).view.search = event.target.value; setSearch(event.target.value); }} /></label><label><span className="sr-only">{t("Sắp xếp thiệp")}</span><select aria-label={t("Sắp xếp thiệp")} value={sort} onChange={(event) => { const value = event.target.value as typeof sort; dashboardCache(ownerId).view.sort = value; setSort(value); }}><option value="updated">{t("Cập nhật gần đây")}</option><option value="created">{t("Tạo gần đây")}</option><option value="name">{t("Tên thiệp")}</option></select></label></div>
      </div>}
      {error && <div className="account-error" role="alert">{t(error)} <button type="button" onClick={() => void load()}>{t("Tải lại")}</button></div>}
      {loading ? <PageSkeleton compact label="Đang tải thiệp…" /> : error && items.length === 0 ? null : visible.length === 0 ? <div className="invitation-dashboard-empty"><h2>{t("Chưa có thiệp trong mục này")}</h2><p>{t(search ? "Không tìm thấy thiệp phù hợp. Hãy thử tên khác." : "Các thiệp phù hợp sẽ xuất hiện tại đây.")}</p><Link href={business ? "/partner/customers" : "/templates"}>{t(business ? "Tạo thiệp cho khách hàng" : "Khám phá mẫu thiệp")}</Link></div> : <div className="invitation-dashboard-grid">
        {visible.map((record) => {
          if (record.kind === "referral") {
            const item = record.item;
            return <article className="invitation-card partner-referred-invitation" key={`referral-${item.id}`}>
              <div className="invitation-card-cover">
                <div className="invitation-card-image partner-referral-illustration" role="img" aria-label={t("Thiệp giới thiệu riêng tư")}>
                  <div><FileText size={50} strokeWidth={1.2} aria-hidden="true" /><Share2 size={22} aria-hidden="true" /></div>
                </div>
                <span className={`invitation-card-status ${item.status === "expired" ? "is-expired" : ""}`}>
                  {t(item.status === "published" ? "Đã xuất bản" : item.status === "expired" ? "Hết hạn" : "Chưa xuất bản")}</span>
                <span className={`publication-plan is-${item.plan}`}>{item.plan[0].toUpperCase() + item.plan.slice(1)}</span>
              </div>
              <div className="invitation-card-content">
                <span className="partner-referral-source"><Share2 size={14} aria-hidden="true" />{t("Thiệp giới thiệu")}</span>
                <h2>{t("Thiệp")} {item.id.slice(0, 8)}</h2>
                <p>{t("Ngày mua")}: <time dateTime={item.purchasedAt}>{new Intl.DateTimeFormat(localeLanguage(locale),
                  { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(item.purchasedAt))}</time></p>
                <dl className="partner-referral-amounts">
                  <div><dt>{t("Doanh số đủ điều kiện")}</dt><dd>{new Intl.NumberFormat(localeLanguage(locale)).format(item.eligibleSales)}đ</dd></div>
                  <div><dt>{t("Hoa hồng đã ghi nhận")}</dt><dd>{new Intl.NumberFormat(localeLanguage(locale)).format(item.earnedCommissions)}đ</dd></div>
                </dl>
                <p className="partner-referral-readonly"><LockKeyhole size={15} aria-hidden="true" />{t("Chỉ xem · Thiệp riêng tư của khách hàng")}</p>
              </div>
            </article>;
          }
          if (record.kind === "publication") {
            const item = record.item;
            const state = publicationState(item, now);
            const validity = publicationValidity(item, now);
            const template = getTemplate(item.template_id);
            const date = (value: string | number) => new Intl.DateTimeFormat(localeLanguage(locale), { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
            const guestAllowed = publicationAllowsGuestManagement(item);
            const query = new URLSearchParams({ publicationId: item.id });
            return <article className="invitation-card publication-card" key={`publication-${item.id}`}>
              <div className="invitation-card-cover">
                <CoverImage source={publicationCover(item)} fallback={template?.image ?? "/images/flowers.jpg"} name={record.name} />
                <span className={`invitation-card-status ${state.expired ? "is-expired" : ""}`}>{t(state.expired ? "Hết hạn" : state.active ? "Đã xuất bản" : "Không khả dụng")}</span>
                {item.entitlement && <span className={`publication-plan is-${item.entitlement.plan}`}>{item.entitlement.plan[0].toUpperCase() + item.entitlement.plan.slice(1)}</span>}
              </div>
              <div className="invitation-card-content">
                <h2>{record.name}</h2>
                {business && <p>{t("Khách hàng")}: {customerName(item.invitation_id)}</p>}
                <p>{t("Mẫu")} {template?.name ?? item.template_id}</p>
                {item.entitlement?.source === "payment" && <p className="publication-payment">{item.paymentAmount !== null
                    ? `${t("Đã thanh toán")}: ${new Intl.NumberFormat(localeLanguage(locale)).format(item.paymentAmount)}đ`
                    : t("Không xác nhận được thông tin thanh toán.")}</p>}
                <div className="publication-validity">
                  <div className="publication-validity-heading"><strong>{t("Thời hạn còn lại")}</strong>
                    {validity && <span>{validity.remainingDays} {t("ngày")}{validity.percentage !== null && ` · ${Math.round(validity.percentage)}%`}</span>}
                  </div>
                  {validity?.percentage !== null && validity?.percentage !== undefined && <progress
                    className={state.expired ? "is-expired" : validity.percentage > 30 ? "is-healthy" : validity.percentage >= 10 ? "is-soon" : "is-urgent"}
                    max={100} value={validity.percentage} aria-label={t("Thời hạn còn lại")} />}
                  <div className="publication-validity-dates"><span>{t("Ngày xuất bản")}: {date(item.published_at)}</span>
                    <span>{t("Ngày hết hạn")}: {validity ? date(validity.expiry) : t("Không có dữ liệu")}</span></div>
                </div>
                {guestAllowed && <PublicationStats invitationId={item.invitation_id} publicationId={item.id} />}
                <div className="publication-actions">
                  <Link href={`/editor/cloud/${item.invitation_id}`}>{t("Chỉnh sửa thiệp")}</Link>
                  {state.active && <><Link className="publication-primary" href={`/w/${item.slug}`} target="_blank"><ExternalLink size={16} aria-hidden="true" />{t("Xem thiệp")}</Link><CopyPublicationLink slug={item.slug} /></>}
                  {guestAllowed && <><Link href={`/thiep-cua-toi/${item.invitation_id}/khach-moi?${query}`}><Users size={16} aria-hidden="true" />{t("Quản lý khách mời")}</Link><a href={`/api/invitations/${item.invitation_id}/rsvps/export?${query}`}><FileDown size={16} aria-hidden="true" />{t("Xuất Excel")}</a></>}
                </div>
              </div>
            </article>;
          }
          const item = record.item;
          const template = getTemplate(item.template_id);
          const details = lifecycle.find((entry) => entry.invitationId === item.id);
          const state = details ? lifecycleDisplay(details, item.status, now) : null;
          const date = (value: string) => new Intl.DateTimeFormat(localeLanguage(locale), { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
          const images = item.content?.images;
          const displayName = invitationDisplayName(item.content, item.title);
          const cover = (item.theme_configuration?.heroBackground?.visible !== false ? images?.["hero-background"] : undefined) || images?.cover || images?.hero || item.content?.artwork?.photo;
          return <article className="invitation-card" key={item.id}>
            <div className="invitation-card-cover">
              <CoverImage key={cover} source={cover} fallback={template?.image ?? "/images/flowers.jpg"} name={displayName} />
              <span className={`invitation-card-status ${state?.expired ? "is-expired" : ""}`}>{t(state?.label ?? (item.status === "draft" ? "Bản nháp" : "Không xác định"))}</span>
            </div>
            <div className="invitation-card-content">
              <div className="invitation-card-title-row">
              {editing === item.id ? <form onSubmit={(event) => { event.preventDefault(); void mutate(item, "rename"); }}><label>{t("Tên thiệp")}<input autoFocus maxLength={200} required value={title} onChange={(event) => setTitle(event.target.value)} /></label><div className="invitation-card-actions"><button disabled={!!busy}>{t("Lưu tên")}</button><button type="button" disabled={!!busy} onClick={() => setEditing(null)}>{t("Hủy")}</button></div></form> : <h2>{displayName}</h2>}
              <div className="invitation-card-menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null); }} onKeyDown={(event) => { if (event.key === "Escape") { setMenu(null); event.currentTarget.querySelector("button")?.focus(); } }}>
                <button type="button" className="invitation-menu-trigger" aria-label={`${t("Tùy chọn thiệp")} ${item.title}`} aria-expanded={menu === item.id} onClick={() => setMenu(menu === item.id ? null : item.id)}><MoreHorizontal size={20} /></button>
                {menu === item.id && <div className="invitation-menu">
                  <button disabled={!!busy} onClick={() => { setEditing(item.id); setTitle(item.title); setMenu(null); }}>{t("Đổi tên")}</button>
                  <button className="invitation-menu-delete" disabled={!!busy} onClick={() => { setDeleting(item.id); setMenu(null); }}>{t("Xóa")}</button>
                </div>}
              </div></div>
              <p>{t("Mẫu")} {template?.name ?? item.template_id}</p><p>{t("Cập nhật")} {new Intl.DateTimeFormat(localeLanguage(locale), { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.updated_at))}</p>
              {business && <p>{t("Khách hàng")}: {customerName(item.id)}</p>}
              {item.status === "draft" && details?.processing && <p>{t("Đã thanh toán, đang xử lý xuất bản.")}</p>}
              {item.status === "published" && details && state && details.source !== "none" && <div className="invitation-validity">
                <strong>{details.source === "payment" ? `${t("Gói")} ${details.plan ? details.plan[0].toUpperCase() + details.plan.slice(1) : t("không xác định")}` : t(details.source === "development" ? "Xuất bản thử nghiệm" : "Thiệp xuất bản trước đây")}</strong>
                {details.source === "development" && details.plan && <p>{t("Gói thử nghiệm:")} {details.plan[0].toUpperCase() + details.plan.slice(1)}</p>}
                {details.source === "payment" && <dl>
                  <div><dt>{t("Đã thanh toán")}</dt><dd>{details.amount === null ? t("Không có dữ liệu") : `${new Intl.NumberFormat(localeLanguage(locale)).format(details.amount)}đ`}</dd></div>
                  <div><dt>{t("Ngày xuất bản")}</dt><dd>{details.publishedAt ? date(details.publishedAt) : t("Không có dữ liệu")}</dd></div>
                  <div><dt>{t("Hết hạn")}</dt><dd>{details.expiresAt ? date(details.expiresAt) : t("Không có dữ liệu")}</dd></div>
                </dl>}
                {details.source === "payment" && state.progress !== null && <progress className={state.expired || (state.remaining !== null && state.remaining <= 30) ? "is-warning" : undefined} max={100} value={state.progress} aria-label={t("Thời hạn còn lại")} />}
                {details.source === "payment" && <p>{details.entitlementStatus === "revoked" ? t("Quyền hiển thị công khai không khả dụng. Bạn vẫn có thể chỉnh sửa bản lưu.") : state.expired ? t("Thiệp đã hết hạn hiển thị công khai. Bạn vẫn có thể chỉnh sửa bản lưu.") : state.remaining === null ? t("Không xác định được thời hạn.") : state.remaining <= 30 ? `${t("Thiệp sắp hết hạn · Còn ")}${state.remaining}${t("ngày")}` : `${t("Còn ")}${state.remaining}${t("ngày")}`}</p>}
              </div>}
              <div className="invitation-card-actions invitation-card-primary-actions"><Link className="invitation-edit-action" href={`/editor/cloud/${item.id}`}>{t(item.status === "draft" ? "Chỉnh sửa thiệp" : "Chỉnh sửa")}</Link>{state?.canShare && item.wedding_slug && <Link href={`/w/${item.wedding_slug}`} target="_blank" aria-label={t("Xem thiệp đã xuất bản")}>{t("Xem thiệp")}</Link>}</div>
              {deleting === item.id && <div className="invitation-delete-confirm"><p>{t("Xóa thiệp này? Thao tác không thể hoàn tác. Các tệp đã tải lên chưa được xóa tự động.")}</p><button disabled={!!busy} onClick={() => void mutate(item, "delete")}>{t(busy === item.id ? "Đang xóa…" : "Xác nhận xóa")}</button><button disabled={!!busy} onClick={() => setDeleting(null)}>{t("Hủy")}</button></div>}
            </div>
          </article>;
        })}
      </div>}
      {!business && <p className="invitation-dashboard-note">{t("Ảnh và nhạc tự tải lên chỉ lưu trên thiết bị, chưa được đồng bộ. Các bản nháp trên thiết bị vẫn được giữ nguyên.")}</p>}
    </div>
  </Container>;
}
