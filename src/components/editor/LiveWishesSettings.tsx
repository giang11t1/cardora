"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import type { LiveWishesSettings as Settings } from "@/lib/wedding-wishes";

export function LiveWishesSettings({ value, onChange, onPreview, onBack }: { value: Settings; onChange: (value: Settings) => void; onPreview: () => void; onBack?: () => void }) {
  const { t } = useAppLocale();
  const update = (patch: Partial<Settings>) => onChange({ ...value, ...patch });
  return <section className="live-wishes-settings" aria-label={t("Cài đặt lời chúc trực tiếp")}>
    {onBack && <button type="button" className="text-link" onClick={onBack}><T text={"Quay lại hiệu ứng"} /></button>}
    <h3><T text={"Lời chúc trực tiếp"} /></h3>
    <p className="form-hint"><T text={"Bình luận nổi trong vùng thiệp đang xem. Lời chúc thử không được lưu sau khi tải lại trang."} /></p>
    <label><input type="checkbox" checked={value.guestbookEnabled} onChange={(event) => update({ guestbookEnabled: event.target.checked })} /> <T text={"Bật sổ lời chúc"} /></label>
    <label><input type="checkbox" checked={value.enabled} onChange={(event) => update({ enabled: event.target.checked })} /> <T text={"Bật lời chúc trực tiếp"} /></label>
    <label><input type="checkbox" checked={value.allowSubmissions} onChange={(event) => update({ allowSubmissions: event.target.checked })} /> <T text={"Cho phép gửi lời chúc"} /></label>
    <button type="button" className="button button-outline" onClick={onPreview}><T text={"Xem thử hiệu ứng"} /></button>
    <p className="form-hint"><T text={"Xem thử trong 8 giây; rời phần RSVP để xem hiệu ứng."} /></p>
    <label><input type="checkbox" checked={value.hearts} onChange={(event) => update({ hearts: event.target.checked })} /> <T text={"Hiện nút thả tim"} /></label>
    <label><T text={"Màu nền bình luận"} /><input type="color" value={value.backgroundColor} onChange={(event) => update({ backgroundColor: event.target.value })} /></label>
    <label><T text={"Màu chữ bình luận"} /><input type="color" value={value.textColor} onChange={(event) => update({ textColor: event.target.value })} /></label>
    <label><T text={"Độ đậm nền bình luận ("} />{Math.round(value.backgroundOpacity * 100)}%)<input type="range" min="0" max="1" step="0.05" value={value.backgroundOpacity} onChange={(event) => update({ backgroundOpacity: event.target.valueAsNumber })} /></label>
    <label><T text={"Số bình luận hiển thị"} /><select value={value.maxVisible} onChange={(event) => update({ maxVisible: Number(event.target.value) })}>{[1, 2, 3, 4, 5].map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
    <label><T text={"Thời gian hiển thị (giây)"} /><input type="range" min="3" max="20" step="1" value={value.displayDuration} onChange={(event) => update({ displayDuration: event.target.valueAsNumber })} /><output>{value.displayDuration} <T text={"giây"} /></output></label>
    <label><T text={"Thời gian chuyển động (giây)"} /><input type="range" min="0.15" max="1.5" step="0.05" value={value.animationDuration} onChange={(event) => update({ animationDuration: event.target.valueAsNumber })} /><output>{value.animationDuration} <T text={"giây"} /></output></label>
  </section>;
}
