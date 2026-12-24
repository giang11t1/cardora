"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Copy, Download, Monitor, Share2, Smartphone } from "lucide-react";
import dynamic from "next/dynamic";
import { mockWedding } from "@/lib/wedding";
import { rsvpEventTotals, validateRsvpForWedding, type RsvpEntry } from "@/lib/wedding-rsvp";
import { minimumPlanForFeature } from "@/lib/payment-plans";
import { publishingPackages } from "@/config/publishing-packages";
import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { localeLanguage } from "@/lib/i18n/translate";
import { publicSiteOrigin } from "@/lib/site-metadata";

const CanvasEditor = dynamic(() => import("./atelier/canvas-editor").then((module) => module.CanvasEditor), { loading: () => <div className="atelier-loading" role="status"><T text="Đang mở bàn thiết kế…" /></div> });
const exampleResponses: RsvpEntry[] = [
  { id: "example-1", guestName: "Mai Anh", attending: true, events: [{ eventId: "bride", attendeeCount: 1 }, { eventId: "reception", attendeeCount: 2 }], message: "Hẹn gặp hai bạn!" },
  { id: "example-2", guestName: "Hoàng Nam", attending: true, events: [{ eventId: "groom", attendeeCount: 1 }], message: "" },
  { id: "example-3", guestName: "Ngọc Linh", attending: false, events: [], message: "Chúc hai bạn hạnh phúc!" },
];

export function EditorDemonstration() {
  return <section className="studio-section container" id="atelier"><div className="studio-section-heading"><div><span className="studio-kicker"><T text="Một chút bạn, trong từng chi tiết" /></span><h2><T text="Chạm, kéo, rồi thấy" /><br /><T text="câu chuyện thành hình." /></h2></div><div><p><T text="Đổi kiểu chữ, dịch chuyển lời mời, thử một màu giấy. Không cần biết thiết kế để tạo một tấm thiệp có dấu ấn riêng." /></p><Link className="text-link" href="/editor/dear-love"><T text="Mở editor đầy đủ" /> <ArrowUpRight size={17} /></Link></div></div><CanvasEditor data={mockWedding} compact /></section>;
}

export function GuestInvitationDemonstration() {
  const { t } = useAppLocale();
  const [feedback, setFeedback] = useState("");
  const demoPath = "/demo/dear-love";
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(demoPath, publicSiteOrigin(window.location.origin)).href);
      setFeedback("Đã sao chép đường link demo.");
    } catch {
      setFeedback("Không sao chép được. Hãy mở thiệp demo và sao chép địa chỉ trên trình duyệt.");
    }
  }
  async function shareLink() {
    if (!navigator.share) {
      await copyLink();
      return;
    }
    try {
      await navigator.share({ title: t("Thiệp cưới Cardora"), url: new URL(demoPath, publicSiteOrigin(window.location.origin)).href });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setFeedback("Không thể chia sẻ. Hãy sao chép đường link để gửi qua ứng dụng nhắn tin.");
    }
  }
  return <section className="home-sharing" id="guest-invitations"><div className="container home-sharing-grid">
    <div className="home-sharing-copy">
      <h2><T text="Gửi lời mời yêu thương, chỉ với một đường link." /></h2>
      <p><T text="Xuất bản thiệp cưới của riêng bạn và dễ dàng chia sẻ đến gia đình, bạn bè." /></p>
      <div className="home-share-link"><span><T text="Đường link thiệp demo" /></span><code>/demo/dear-love</code><button type="button" onClick={copyLink}><Copy size={16} /> <T text="Sao chép link thiệp" /></button></div>
      <div className="home-share-actions"><Link className="button" href={demoPath}><T text="Mở thiệp demo" /> <ArrowUpRight size={16} /></Link><button className="button button-outline" type="button" onClick={shareLink}><Share2 size={16} /> <T text="Chia sẻ qua ứng dụng" /></button></div>
      <p className="home-share-note"><Smartphone size={17} /><Monitor size={17} /> <T text="Xem đẹp trên điện thoại và máy tính. Chia sẻ qua ứng dụng nhắn tin yêu thích." /></p>
      <p className="home-share-note"><T text="Đây là đường link demo, không phải thiệp đã xuất bản của bạn." /></p>
      <p role="status" className="demo-feedback">{t(feedback)}</p>
    </div>
    <div className="home-share-preview"><iframe src="/thumbnail/dear-love" title={t("Xem trước mẫu thiệp Dear Love")} loading="lazy" tabIndex={-1} /><span>Dear Love · <T text="Thiệp minh họa" /></span></div>
  </div></section>;
}

function exportResponses(entries: RsvpEntry[], events: { id: string; title: string }[], t: (text: string) => string) {
  const quote = (value: string | number) => `"${String(value).replace(/^(?:[\t\r\n]|[ \t\r\n]*[=+\-@])/, "'$&").replaceAll('"', '""')}"`;
  const rows = [
    [t("Tên khách"), t("Phản hồi"), ...events.map((event) => `${t("Số người")}: ${t(event.title)}`), t("Lời nhắn")],
    ...entries.map((entry) => [entry.guestName, t(entry.attending ? "Tham dự" : "Không tham dự"), ...events.map((event) => entry.events.find((item) => item.eventId === event.id)?.attendeeCount ?? 0), exampleResponses.some((example) => example.id === entry.id) ? t(entry.message) : entry.message]),
  ];
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((row) => row.map(quote).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = "cardora-rsvp-demo.csv"; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function RsvpManagementDemonstration() {
  const { t, locale } = useAppLocale();
  const [entries, setEntries] = useState(exampleResponses);
  const [name, setName] = useState("");
  const [attending, setAttending] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState("");
  const events = mockWedding.events;
  const totals = rsvpEventTotals(entries);
  const confirmed = entries.filter((entry) => entry.attending).length;
  const plan = publishingPackages.find((item) => item.id === minimumPlanForFeature("rsvp"))?.name;
  return <section className="home-rsvp container" id="rsvp-management">
    <div className="home-rsvp-heading"><h2><T text="Quản lý khách mời. An tâm chuẩn bị ngày cưới." /></h2><p>{t("Thử gửi một lời hồi đáp và xem danh sách thay đổi ngay. RSVP và quản lý khách mời từ gói {plan}.").replace("{plan}", plan ?? "")}</p></div>
    <div className="home-rsvp-grid">
      <form className="home-rsvp-form" onSubmit={(event) => {
        event.preventDefault();
        const result = validateRsvpForWedding({ guestName: name, attending, events: attending ? selected.map((eventId) => ({ eventId, attendeeCount: counts[eventId] ?? 1 })) : [], message }, events.map((item) => item.id), 100);
        if (!result.success) {
          const issue = result.error.issues[0];
          setFeedback(issue?.code === "custom" ? issue.message : "Vui lòng kiểm tra thông tin phản hồi.");
          return;
        }
        setEntries((current) => [{ ...result.data, id: crypto.randomUUID() }, ...current]);
        setName(""); setMessage(""); setSelected([]); setCounts({}); setFeedback("Đã thêm phản hồi vào bản minh họa.");
      }}>
        <h3><T text="Gửi phản hồi demo" /></h3>
        <label><T text="Tên khách mời" /><input value={name} onChange={(event) => setName(event.target.value)} maxLength={150} required /></label>
        <fieldset><legend><T text="Xác nhận tham dự" /></legend><div className="home-rsvp-options"><label><input type="radio" name="home-attending" checked={attending} onChange={() => setAttending(true)} /> <T text="Sẽ tham dự" /></label><label><input type="radio" name="home-attending" checked={!attending} onChange={() => setAttending(false)} /> <T text="Không tham dự" /></label></div></fieldset>
        {attending && <fieldset><legend><T text="Chọn buổi lễ và số người tham dự" /></legend>{events.map((item) => <div className="home-rsvp-event" key={item.id}><label><input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /> {t(item.title)}</label>{selected.includes(item.id) && <label className="home-rsvp-count"><T text="Số người" /> <input aria-label={`${t("Số người")} ${t(item.title)}`} type="number" min={1} max={100} value={counts[item.id] ?? 1} onChange={(event) => setCounts((current) => ({ ...current, [item.id]: Number(event.target.value) }))} /></label>}</div>)}</fieldset>}
        <label><T text="Lời nhắn (không bắt buộc)" /><textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={300} rows={2} /></label>
        <button className="button" type="submit"><T text="Gửi phản hồi demo" /></button><p role="status" className="demo-feedback">{t(feedback)}</p>
      </form>
      <div className="home-rsvp-summary">
        <div className="home-rsvp-summary-header"><h3><T text="Danh sách hồi đáp" /></h3><button type="button" className="text-link" onClick={() => exportResponses(entries, events, t)}><Download size={16} /> <T text="Xuất CSV demo" /></button></div>
        <div className="home-rsvp-metrics"><div><strong>{entries.length}</strong><span><T text="Phản hồi" /></span></div><div><strong>{confirmed}</strong><span><T text="Tham dự" /></span></div><div><strong>{entries.length - confirmed}</strong><span><T text="Không tham dự" /></span></div></div>
        <div className="home-rsvp-progress">
          {([[confirmed, "Tham dự"], [entries.length - confirmed, "Không tham dự"]] as const).map(([count, label]) => <div key={label}>
            <div><span>{t(label)}</span><strong>{entries.length ? Math.round(count / entries.length * 100) : 0}%</strong></div>
            <progress aria-label={t(label)} value={count} max={entries.length || 1} />
          </div>)}
        </div>
        <h4><T text="Số người theo buổi lễ" /></h4><div className="home-rsvp-totals">{events.map((event) => { const count = totals.get(event.id) ?? 0; return <div key={event.id}><span>{t(event.title)}</span><strong>{new Intl.NumberFormat(localeLanguage(locale)).format(count)} {locale === "en" ? count === 1 ? "guest" : "guests" : "người"}</strong></div>; })}</div>
        <h4><T text="Phản hồi gần đây" /></h4><ul className="home-rsvp-recent">{entries.slice(0, 3).map((entry) => <li key={entry.id}><div><strong>{entry.guestName}</strong>{entry.message && <p>{exampleResponses.some((example) => example.id === entry.id) ? t(entry.message) : entry.message}</p>}</div><span>{t(entry.attending ? "Tham dự" : "Không tham dự")}</span></li>)}</ul>
        <p className="home-rsvp-disclaimer"><T text="Dữ liệu hư cấu chỉ lưu trong phiên trang này, không gửi đến thiệp hay danh sách khách thật." /></p>
      </div>
    </div>
  </section>;
}
