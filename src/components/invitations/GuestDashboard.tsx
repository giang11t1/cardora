"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { browserSupabase } from "@/lib/supabase/browser";
import "@/app/guest-management.css";
import { FeatureEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { localeLanguage } from "@/lib/i18n/translate";

type Rsvp = { id: string; full_name: string; attending: boolean; attendee_count: number; guest_side: "bride" | "groom" | "both"; submitted_at: string };
const subscribeLocation = () => () => {};
const locationOrigin = () => typeof window === "undefined" ? "" : window.location.origin;
const serverOrigin = () => "";
export function GuestDashboard({ invitationId, ownerId, title, slug, invitations }: { invitationId: string; ownerId: string; title: string; slug: string | null; invitations: { id: string; title: string }[] }) {
  const { t, locale } = useAppLocale();
  const router = useRouter();
  const origin = useSyncExternalStore(subscribeLocation, locationOrigin, serverOrigin);
  const [rows, setRows] = useState<Rsvp[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [search, setSearch] = useState(""); const [attendance, setAttendance] = useState(""); const [side, setSide] = useState(""); const [page, setPage] = useState(1);
  const load = useCallback(async () => { setLoading(true); setError(""); try {
    const client = browserSupabase(); if (!client) throw new Error("Dịch vụ tài khoản chưa được cấu hình.");
    const { data: { user }, error: authError } = await client.auth.getUser(); if (authError || user?.id !== ownerId) throw new Error("Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.");
    const { data, error: readError } = await client.from("invitation_rsvps").select("id, full_name, attending, attendee_count, guest_side, submitted_at").eq("invitation_id", invitationId).order("submitted_at", { ascending: false });
    if (readError) throw new Error("Không tải được phản hồi. Hãy thử lại."); setRows((data ?? []) as Rsvp[]);
  } catch (failure) { setRows([]); setError(failure instanceof Error ? failure.message : "Không tải được phản hồi."); } finally { setLoading(false); } }, [invitationId, ownerId]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const visible = rows.filter((row) => row.full_name.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")) && (!attendance || String(row.attending) === attendance) && (!side || row.guest_side === side));
  const pages = Math.max(1, Math.ceil(visible.length / 10)); const currentPage = Math.min(page, pages); const shown = visible.slice((currentPage - 1) * 10, currentPage * 10);
  const totalAttending = rows.filter((r) => r.attending).length;
  const link = slug && origin ? `${origin}/w/${slug}` : "";
  return <main id="main-content" className="guest-page"><div className="guest-inner"><Link href="/thiep-cua-toi" className="guest-back">‹ Thiệp của tôi</Link>
    <header className="guest-heading"><div><h1>{t("Quản lý khách mời")}</h1><p>{t("Theo dõi phản hồi từ thiệp cưới của bạn.")}</p>{invitations.length > 1 && <label className="guest-invitation-select">{t("Thiệp cưới")}<select value={invitationId} onChange={(event) => router.push(`/thiep-cua-toi/${event.target.value}/khach-moi`)}>{invitations.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}<span className="guest-current-title">{title}</span></div><button className="guest-primary" disabled={!slug} onClick={async () => { const response = await fetch(`/api/invitations/${invitationId}/rsvps/export`); if (!response.ok) { setError("Không thể xuất danh sách."); return; } const blob = await response.blob(); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "guest-list.xlsx"; anchor.click(); URL.revokeObjectURL(url); }}>{t("Xuất Excel")}</button></header>
    {slug ? <section className="guest-list guest-share"><label>{t("Đường dẫn thiệp cưới đã xuất bản")}<input readOnly value={link} aria-label={t("Đường dẫn thiệp cưới")} /></label><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopyStatus("Đã sao chép liên kết."); } catch { setCopyStatus("Không thể sao chép liên kết trên thiết bị này."); } }}>{t("Sao chép liên kết")}</button>{copyStatus && <span role="status">{t(copyStatus)}</span>}</section> : <section className="guest-error guest-unpublished"><div><strong>{t("Thiệp cưới chưa được xuất bản")}</strong><p>{t("Khách mời chỉ có thể gửi phản hồi sau khi thiệp được xuất bản. Mở thiệp trong trình chỉnh sửa, chọn “Xuất bản”, rồi quay lại đây để theo dõi phản hồi.")}</p></div><Link className="guest-primary" href={`/editor/cloud/${invitationId}`}>{t("Mở thiệp để xuất bản")}</Link></section>}
    <section className="guest-stats" aria-label={t("Thống kê phản hồi")}>{[["Tổng phản hồi", rows.length], ["Xác nhận tham dự", totalAttending], ["Không tham dự", rows.length - totalAttending], ["Tổng số người dự kiến tham dự", rows.reduce((sum, r) => sum + (r.attending ? r.attendee_count : 0), 0)]].map(([label, count]) => <div key={label}><span>{t(String(label))}</span><strong>{loading || error ? "—" : count}</strong></div>)}</section>
    <section className="guest-list"><div className="guest-list-heading"><div><h2>{t("Phản hồi RSVP")}</h2><p>{t("Mới nhất trước")}</p></div></div><div className="guest-filters"><label>{t("Tìm theo tên")}<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Họ và tên")} /></label><label>{t("Trạng thái")}<select value={attendance} onChange={(e) => setAttendance(e.target.value)}><option value="">{t("Tất cả")}</option><option value="true">{t("Tham dự")}</option><option value="false">{t("Không tham dự")}</option></select></label><label>{t("Khách mời của")}<select value={side} onChange={(e) => setSide(e.target.value)}><option value="">{t("Tất cả")}</option><option value="bride">{t("Cô dâu")}</option><option value="groom">{t("Chú rể")}</option><option value="both">{t("Cả hai")}</option></select></label></div>
      {error && <div role="alert" className="guest-error">{t(error)} <button onClick={() => void load()}>{t("Tải lại")}</button></div>}
      {loading ? <p role="status">{t("Đang tải phản hồi…")}</p> : !error && !rows.length ? <div className="guest-empty"><h3>{t("Chưa có phản hồi")}</h3><p>{t("Các phản hồi từ thiệp cưới đã xuất bản sẽ xuất hiện tại đây.")}</p></div> : !error && !shown.length ? <div className="guest-empty"><h3>{t("Không tìm thấy phản hồi")}</h3><p>{t("Thử thay đổi từ khóa hoặc bộ lọc.")}</p></div> : !error && <><div className="guest-rows guest-table-wrap"><table className="guest-table"><thead><tr><th>{t("Họ và tên")}</th><th>{t("Trạng thái tham dự")}</th><th>{t("Số người tham dự")}</th><th>{t("Khách mời của")}</th><th>{t("Thời gian gửi phản hồi")}</th></tr></thead><tbody>{shown.map((row) => <tr key={row.id}><td>{row.full_name}</td><td><span className={`guest-status is-${row.attending ? "confirmed" : "declined"}`}>{t(row.attending ? "Tham dự" : "Không tham dự")}</span></td><td>{row.attendee_count}</td><td>{t(row.guest_side === "bride" ? "Cô dâu" : row.guest_side === "groom" ? "Chú rể" : "Cả hai")}</td><td>{new Date(row.submitted_at).toLocaleString(localeLanguage(locale), { dateStyle: "medium", timeStyle: "short" })}</td></tr>)}</tbody></table></div><nav className="guest-pagination" aria-label={t("Phân trang")}><button disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>{t("Trước")}</button><span>{t("Trang")} {currentPage} / {pages}</span><button disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>{t("Sau")}</button></nav></>}
    </section></div></main>;
}
