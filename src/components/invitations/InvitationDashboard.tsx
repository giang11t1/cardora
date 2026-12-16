"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, FileText, Layers3, MoreHorizontal, Plus, Search, Send } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { z } from "zod";
import { getTemplate } from "@/lib/catalog";
import { browserSupabase } from "@/lib/supabase/browser";
import { lifecycleDisplay, lifecycleSchema, type InvitationLifecycle } from "@/lib/invitation-lifecycle";
import { imageSourceSchema } from "@/lib/wedding-modules";
import { localImageRepository } from "@/lib/wedding-images";

const invitationSchema = z.object({
  id: z.string().uuid(), title: z.string(), template_id: z.string(),
  status: z.enum(["draft", "published"]),
  wedding_slug: z.string().nullable(),
  updated_at: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  created_at: z.string().refine((value) => Number.isFinite(Date.parse(value))).optional(),
  content: z.object({ images: z.record(z.string(), z.string()).catch({}).optional(), artwork: z.object({ photo: z.string() }).nullish().catch(undefined) }).passthrough().nullish().catch(undefined),
  theme_configuration: z.object({ heroBackground: z.object({ visible: z.boolean().optional() }).nullish() }).passthrough().nullish().catch(undefined),
});
type Invitation = z.infer<typeof invitationSchema>;

function CoverImage({ source, fallback, name }: { source?: string; fallback: string; name: string }) {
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
  const safe = source && imageSourceSchema.safeParse(source).success ? source : undefined;
  const resolved = safe?.startsWith("local-image:") ? local?.source === safe ? local.url : undefined : safe;
  return <div className="invitation-card-image" role="img" aria-label={`Ảnh bìa ${name}`} style={{ backgroundImage: `url("${fallback}")` }}>
    {resolved && !failed && <Image src={resolved} alt="" width={400} height={240} unoptimized onError={() => setFailed(true)} />}
  </div>;
}

export function InvitationDashboard({ ownerId }: { ownerId: string }) {
  const [items, setItems] = useState<Invitation[]>([]);
  const [lifecycle, setLifecycle] = useState<InvitationLifecycle[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "draft" | "published" | "expired">("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"updated" | "created" | "name">("updated");
  const [menu, setMenu] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const loadVersion = useRef(0);
  const clock = useRef<{ serverTime: number; receivedAt: number } | null>(null);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setError("");
    setItems([]);
    setLifecycle([]);
    const client = browserSupabase();
    if (!client) {
      setError("Dịch vụ tài khoản chưa được cấu hình.");
      setLoading(false);
      return;
    }
    try {
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || user?.id !== ownerId) throw new Error("Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.");
      const { data, error: queryError } = await client.from("invitations")
        .select("id, title, template_id, status, wedding_slug, updated_at, created_at, content, theme_configuration")
        .eq("owner_id", ownerId).order("updated_at", { ascending: false });
      if (queryError) throw new Error("Không tải được danh sách thiệp. Hãy thử lại.");
      const parsed = z.array(invitationSchema).safeParse(data);
      if (!parsed.success) throw new Error("Dữ liệu thiệp không hợp lệ. Hãy liên hệ hỗ trợ.");
      if (version === loadVersion.current) { setItems(parsed.data); setLifecycle([]); }
      const response = await fetch("/api/invitations/lifecycle", { cache: "no-store" });
      if (!response.ok) throw new Error("Không tải được thông tin gói thiệp. Hãy thử lại.");
      const lifecycleResult = z.object({ serverTime: z.number().finite(), invitations: z.array(lifecycleSchema) }).safeParse(await response.json());
      if (!lifecycleResult.success || parsed.data.some((item) => !lifecycleResult.data.invitations.some((entry) => entry.invitationId === item.id))) throw new Error("Thông tin gói thiệp không hợp lệ. Hãy tải lại.");
      if (version === loadVersion.current) {
        clock.current = { serverTime: lifecycleResult.data.serverTime, receivedAt: performance.now() };
        setItems(parsed.data); setLifecycle(lifecycleResult.data.invitations); setNow(lifecycleResult.data.serverTime);
      }
    } catch (failure) {
      if (version === loadVersion.current) {
        setLifecycle([]);
        setError(failure instanceof Error ? failure.message : "Không tải được danh sách thiệp. Hãy thử lại.");
      }
    } finally { if (version === loadVersion.current) setLoading(false); }
  }, [ownerId]);

  useEffect(() => {
    const versionRef = loadVersion;
    const client = browserSupabase();
    if (!client) {
      const timer = window.setTimeout(() => { void load(); }, 0);
      return () => window.clearTimeout(timer);
    }
    let timer: number | undefined;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      window.clearTimeout(timer);
      if (session?.user.id === ownerId) {
        // Supabase auth callbacks must not await another auth operation.
        timer = window.setTimeout(() => { void load(); }, 0);
      } else {
        ++versionRef.current;
        setItems([]);
        setLifecycle([]);
        setLoading(false);
        setError("Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.");
      }
    });
    return () => { window.clearTimeout(timer); ++versionRef.current; subscription.unsubscribe(); };
  }, [load, ownerId]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (clock.current) setNow(clock.current.serverTime + performance.now() - clock.current.receivedAt);
    }, 1000);
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);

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
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể cập nhật thiệp. Hãy thử lại.");
    } finally { setBusy(null); }
  }

  async function unpublish(item: Invitation) {
    const client = browserSupabase();
    if (!client || busy) return;
    setBusy(item.id); setError("");
    const { data, error: actionError } = await client.rpc("unpublish_wedding_invitation", { target_id: item.id });
    if (actionError || !data) setError("Không thể gỡ xuất bản thiệp. Hãy thử lại.");
    else await load();
    setBusy(null);
  }

  const stateFor = (item: Invitation) => {
    const details = lifecycle.find((entry) => entry.invitationId === item.id);
    return details ? lifecycleDisplay(details, item.status, now) : null;
  };
  const matches = (item: Invitation, value: typeof filter) => value === "all" || (value === "draft" ? item.status === "draft" : value === "expired" ? item.status === "published" && stateFor(item)?.expired : item.status === "published" && stateFor(item) !== null && !stateFor(item)?.expired);
  const visible = items.filter((item) => matches(item, filter) && item.title.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))).sort((a, b) => sort === "name" ? a.title.localeCompare(b.title, "vi") : Date.parse(sort === "created" ? b.created_at ?? b.updated_at : b.updated_at) - Date.parse(sort === "created" ? a.created_at ?? a.updated_at : a.updated_at));
  const groups = [["all", "Tất cả", Layers3], ["draft", "Bản nháp", FileText], ["published", "Đã xuất bản", Send], ["expired", "Hết hạn", CalendarClock]] as const;
  const copyLink = async (slug: string) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/w/${slug}`); setNotice("Đã sao chép liên kết thiệp."); }
    catch { setNotice("Không sao chép được liên kết. Hãy thử lại."); }
    setMenu(null);
  };
  const downloadQr = (id: string) => {
    const svg = document.getElementById(`invitation-qr-${id}`);
    if (!svg) { setNotice("Không tạo được mã QR. Hãy thử lại."); return; }
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "ma-qr-thiep.svg"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMenu(null);
  };
  return <main id="main-content" className="invitation-dashboard">
    <div className="invitation-dashboard-inner">
      <header className="invitation-dashboard-heading"><div><h1>Thiệp của tôi</h1><p>Những tấm thiệp được lưu trong tài khoản của bạn.</p></div><Link className="button" href="/templates"><Plus size={17} /> Tạo thiệp</Link></header>
      <div className="invitation-dashboard-stats" aria-label="Thống kê thiệp">
        {groups.map(([value, label, Icon]) => <div key={value}><Icon size={20} aria-hidden="true" /><span>{label}<strong>{loading || (value !== "all" && value !== "draft" && lifecycle.length !== items.length) ? "—" : items.filter((item) => matches(item, value)).length}</strong></span></div>)}
      </div>
      <div className="invitation-dashboard-toolbar">
        <div className="invitation-dashboard-tabs" role="group" aria-label="Lọc thiệp">
          {groups.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
        </div>
        <div className="invitation-dashboard-filters"><label className="invitation-dashboard-search"><Search size={16} aria-hidden="true" /><input aria-label="Tìm theo tên thiệp" placeholder="Tìm tên thiệp" value={search} onChange={(event) => setSearch(event.target.value)} /></label><label><span className="sr-only">Sắp xếp thiệp</span><select aria-label="Sắp xếp thiệp" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}><option value="updated">Cập nhật gần đây</option><option value="created">Tạo gần đây</option><option value="name">Tên thiệp</option></select></label></div>
      </div>
      {error && <div className="account-error" role="alert">{error} <button type="button" onClick={() => void load()}>Tải lại</button></div>}
      {notice && <p role="status">{notice}</p>}
      {loading ? <p role="status">Đang tải thiệp…</p> : error && items.length === 0 ? null : visible.length === 0 ? <div className="invitation-dashboard-empty"><h2>Chưa có thiệp trong mục này</h2><p>{search ? "Không tìm thấy thiệp phù hợp. Hãy thử tên khác." : "Các thiệp phù hợp sẽ xuất hiện tại đây."}</p><Link href="/templates">Khám phá mẫu thiệp</Link></div> : <div className="invitation-dashboard-grid">
        {visible.map((item) => {
          const template = getTemplate(item.template_id);
          const details = lifecycle.find((entry) => entry.invitationId === item.id);
          const state = details ? lifecycleDisplay(details, item.status, now) : null;
          const date = (value: string) => new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
          const images = item.content?.images;
          const cover = (item.theme_configuration?.heroBackground?.visible !== false ? images?.["hero-background"] : undefined) || images?.cover || images?.hero || item.content?.artwork?.photo;
          return <article className="invitation-card" key={item.id}>
            <div className="invitation-card-cover">
              <CoverImage key={cover} source={cover} fallback={template?.image ?? "/images/flowers.jpg"} name={item.title} />
              <span className={`invitation-card-status ${state?.expired ? "is-expired" : ""}`}>{state?.label ?? (item.status === "draft" ? "Bản nháp" : "Không xác định")}</span>
            </div>
            <div className="invitation-card-content">
              <div className="invitation-card-title-row">
              {editing === item.id ? <form onSubmit={(event) => { event.preventDefault(); void mutate(item, "rename"); }}><label>Tên thiệp<input autoFocus maxLength={200} required value={title} onChange={(event) => setTitle(event.target.value)} /></label><div className="invitation-card-actions"><button disabled={!!busy}>Lưu tên</button><button type="button" disabled={!!busy} onClick={() => setEditing(null)}>Hủy</button></div></form> : <h2>{item.title}</h2>}
              <div className="invitation-card-menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null); }} onKeyDown={(event) => { if (event.key === "Escape") { setMenu(null); event.currentTarget.querySelector("button")?.focus(); } }}>
                <button type="button" className="invitation-menu-trigger" aria-label={`Tùy chọn ${item.title}`} aria-expanded={menu === item.id} onClick={() => setMenu(menu === item.id ? null : item.id)}><MoreHorizontal size={20} /></button>
                {menu === item.id && <div className="invitation-menu">
                  <button disabled={!!busy} onClick={() => { setEditing(item.id); setTitle(item.title); setMenu(null); }}>Đổi tên</button>
                  {state?.canShare && item.wedding_slug && <><button type="button" onClick={() => void copyLink(item.wedding_slug!)}>Sao chép liên kết</button><button type="button" onClick={() => downloadQr(item.id)}>Tải mã QR</button><span hidden><QRCodeSVG id={`invitation-qr-${item.id}`} value={`${window.location.origin}/w/${item.wedding_slug}`} size={256} marginSize={4} /></span></>}
                  {item.status === "published" && item.wedding_slug && <button type="button" disabled={!!busy} onClick={() => { setMenu(null); void unpublish(item); }}>Gỡ xuất bản</button>}
                  <button className="invitation-menu-delete" disabled={!!busy} onClick={() => { setDeleting(item.id); setMenu(null); }}>Xóa</button>
                </div>}
              </div></div>
              <p>{template?.name ?? item.template_id}</p><p>Cập nhật {new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.updated_at))}</p>
              {item.status === "draft" && details?.processing && <p>Đã thanh toán, đang xử lý xuất bản.</p>}
              {item.status === "published" && details && state && details.source !== "none" && <div className="invitation-validity">
                <strong>{details.source === "payment" ? `Gói ${details.plan ? details.plan[0].toUpperCase() + details.plan.slice(1) : "không xác định"}` : details.source === "development" ? "Xuất bản thử nghiệm" : "Thiệp xuất bản trước đây"}</strong>
                {details.source === "development" && details.plan && <p>Gói thử nghiệm: {details.plan[0].toUpperCase() + details.plan.slice(1)}</p>}
                {details.source === "payment" && <dl>
                  <div><dt>Đã thanh toán</dt><dd>{details.amount === null ? "Không có dữ liệu" : `${new Intl.NumberFormat("vi-VN").format(details.amount)}đ`}</dd></div>
                  <div><dt>Ngày xuất bản</dt><dd>{details.publishedAt ? date(details.publishedAt) : "Không có dữ liệu"}</dd></div>
                  <div><dt>Hết hạn</dt><dd>{details.expiresAt ? date(details.expiresAt) : "Không có dữ liệu"}</dd></div>
                </dl>}
                {details.source === "payment" && state.progress !== null && <progress max={100} value={state.progress} aria-label="Thời hạn còn lại" />}
                {details.source === "payment" && <p>{details.entitlementStatus === "revoked" ? "Quyền hiển thị công khai không khả dụng. Bạn vẫn có thể chỉnh sửa bản lưu." : state.expired ? "Thiệp đã hết hạn hiển thị công khai. Bạn vẫn có thể chỉnh sửa bản lưu." : state.remaining === null ? "Không xác định được thời hạn." : state.remaining <= 30 ? `Thiệp sắp hết hạn · Còn ${state.remaining} ngày` : `Còn ${state.remaining} ngày`}</p>}
              </div>}
              <div className="invitation-card-actions"><Link className="invitation-edit-action" href={`/editor/cloud/${item.id}`}>{item.status === "draft" ? "Chỉnh sửa thiệp" : "Chỉnh sửa"}</Link>{state?.canShare && item.wedding_slug && <Link href={`/w/${item.wedding_slug}`} target="_blank" aria-label="Xem thiệp đã xuất bản">Xem thiệp</Link>}</div>
              <Link className="invitation-guests-link" href={`/thiep-cua-toi/${item.id}/khach-moi`}>Quản lý khách mời</Link>
              {deleting === item.id && <div className="invitation-delete-confirm"><p>Xóa thiệp này? Thao tác không thể hoàn tác. Các tệp đã tải lên chưa được xóa tự động.</p><button disabled={!!busy} onClick={() => void mutate(item, "delete")}>{busy === item.id ? "Đang xóa…" : "Xác nhận xóa"}</button><button disabled={!!busy} onClick={() => setDeleting(null)}>Hủy</button></div>}
            </div>
          </article>;
        })}
      </div>}
      <p className="invitation-dashboard-note">Ảnh và nhạc tự tải lên chỉ lưu trên thiết bị, chưa được đồng bộ. Các bản nháp trên thiết bị vẫn được giữ nguyên.</p>
    </div>
  </main>;
}
