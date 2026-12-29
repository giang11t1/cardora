"use client";

import { useEffect, useState, type ReactNode } from "react";
import { reunionContentSchema, type ReunionContent } from "@/lib/reunion-content";
import { localDateTime, zonedDateTimeToIso } from "@/lib/wedding-calendar";
import { reorderItems } from "@/lib/wedding-modules";
import "./reunion-editor.css";

export function ReunionContentEditor({ initial, save, images, onChange }: {
  initial: ReunionContent;
  save: (content: ReunionContent) => Promise<void>;
  images?: (content: ReunionContent, change: (content: ReunionContent) => void) => ReactNode;
  onChange?: (content: ReunionContent) => void;
}) {
  const [content, setContent] = useState(initial);
  const [date, setDate] = useState(() => localDateTime(initial.date, initial.timezone));
  const [locationDates, setLocationDates] = useState(() => Object.fromEntries(initial.locations.map((location) => [location.id, localDateTime(location.date, initial.timezone)])));
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!onChange) return;
    try {
      onChange({ ...content, date: zonedDateTimeToIso(date, content.timezone),
        locations: content.locations.map((location) => ({ ...location, date: zonedDateTimeToIso(locationDates[location.id] ?? "", content.timezone) })) });
    } catch { onChange(content); }
  }, [content, date, locationDates, onChange]);
  const update = <K extends keyof ReunionContent>(key: K, value: ReunionContent[K]) => setContent((current) => ({ ...current, [key]: value }));
  const updateSchedule = (id: string, patch: Partial<ReunionContent["schedule"][number]>) => setContent((current) => ({
    ...current, schedule: current.schedule.map((item) => item.id === id ? { ...item, ...patch } : item),
  }));
  const updateLocation = (id: string, patch: Partial<ReunionContent["locations"][number]>) => setContent((current) => ({
    ...current, locations: current.locations.map((item) => item.id === id ? { ...item, ...patch } : item),
  }));
  return <form className="reunion-editor" onSubmit={async (event) => {
    event.preventDefault();
    if (busy) return;
    setStatus("");
    try {
      const next = reunionContentSchema.parse({
        ...content, date: zonedDateTimeToIso(date, content.timezone),
        locations: content.locations.map((location) => ({ ...location, date: zonedDateTimeToIso(locationDates[location.id] ?? "", content.timezone) })),
      });
      setBusy(true);
      await save(next);
      setContent(next);
      setStatus("Đã lưu nội dung họp lớp.");
    } catch (error) {
      setStatus(error instanceof Error && error.name !== "ZodError" ? error.message : "Vui lòng kiểm tra các trường và thử lại.");
    } finally { setBusy(false); }
  }}>
    <fieldset><legend>Thông tin lớp</legend>
      <label>Tên lớp<input required maxLength={120} value={content.className} onChange={(event) => update("className", event.target.value)} /></label>
      <label>Tên trường<input required maxLength={150} value={content.schoolName} onChange={(event) => update("schoolName", event.target.value)} /></label>
      <label>Niên khóa<input required maxLength={80} value={content.academicYears} onChange={(event) => update("academicYears", event.target.value)} /></label>
      <label>Kỷ niệm ngày gặp lại<input required maxLength={150} value={content.anniversary} onChange={(event) => update("anniversary", event.target.value)} /></label>
      <label>Tiêu đề sự kiện<input required maxLength={150} value={content.eventTitle} onChange={(event) => update("eventTitle", event.target.value)} /></label>
      <label>Ngày và giờ gặp mặt<input required type="datetime-local" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label>Thư mời<textarea required maxLength={4000} rows={6} value={content.invitationLetter} onChange={(event) => update("invitationLetter", event.target.value)} /></label>
    </fieldset>
    <fieldset><legend>Lịch trình</legend>
      {content.schedule.map((item, index) => <div className="reunion-editor-item" key={item.id}>
        <label>Giờ<input required type="time" value={item.time} onChange={(event) => updateSchedule(item.id, { time: event.target.value })} /></label>
        <label>Hoạt động<input required maxLength={150} value={item.title} onChange={(event) => updateSchedule(item.id, { title: event.target.value })} /></label>
        <div className="reunion-editor-actions"><button type="button" disabled={index === 0} onClick={() => update("schedule", reorderItems(content.schedule, item.id, content.schedule[index - 1].id))} aria-label={`Chuyển ${item.title} lên`}>Lên</button>
          <button type="button" disabled={index === content.schedule.length - 1} onClick={() => update("schedule", reorderItems(content.schedule, item.id, content.schedule[index + 1].id))} aria-label={`Chuyển ${item.title} xuống`}>Xuống</button>
          <button type="button" onClick={() => update("schedule", content.schedule.filter((entry) => entry.id !== item.id))} aria-label={`Xóa ${item.title}`}>Xóa</button></div>
      </div>)}
      <button type="button" disabled={content.schedule.length >= 50} onClick={() => update("schedule", [...content.schedule, { id: crypto.randomUUID(), time: "08:00", title: "Hoạt động mới" }])}>Thêm hoạt động</button>
    </fieldset>
    <fieldset><legend>Địa điểm</legend>
      {content.locations.map((location, index) => <div className="reunion-editor-item" key={location.id}>
        <label>Tên địa điểm<input required maxLength={150} value={location.name} onChange={(event) => updateLocation(location.id, { name: event.target.value })} /></label>
        <label>Địa chỉ<input required maxLength={500} value={location.address} onChange={(event) => updateLocation(location.id, { address: event.target.value })} /></label>
        <label>Ngày và giờ<input required type="datetime-local" value={locationDates[location.id] ?? ""} onChange={(event) => setLocationDates((current) => ({ ...current, [location.id]: event.target.value }))} /></label>
        <label>Liên kết Google Maps<input type="url" value={location.mapsUrl} onChange={(event) => updateLocation(location.id, { mapsUrl: event.target.value })} /></label>
        <button type="button" disabled={content.locations.length === 1} onClick={() => update("locations", content.locations.filter((entry) => entry.id !== location.id))}>Xóa địa điểm {index + 1}</button>
      </div>)}
      <button type="button" disabled={content.locations.length >= 20} onClick={() => {
        const id = crypto.randomUUID();
        setLocationDates((current) => ({ ...current, [id]: date }));
        update("locations", [...content.locations, { id, name: "Địa điểm mới", address: "", date: content.date, mapsUrl: "" }]);
      }}>Thêm địa điểm</button>
    </fieldset>
    {images?.(content, setContent)}
    <fieldset><legend>Lời kết</legend>
      <label>Lời nhắn<textarea required maxLength={1000} rows={4} value={content.closingMessage} onChange={(event) => update("closingMessage", event.target.value)} /></label>
      <label>Người tổ chức<input maxLength={150} value={content.organizerName} onChange={(event) => update("organizerName", event.target.value)} /></label>
      <label>Thông tin liên hệ<input maxLength={300} value={content.organizerContact} onChange={(event) => update("organizerContact", event.target.value)} /></label>
    </fieldset>
    <button type="submit" disabled={busy}>{busy ? "Đang lưu…" : "Lưu nội dung"}</button>
    {status && <p role="status">{status}</p>}
  </form>;
}
