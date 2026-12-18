"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ImagePlus, RefreshCw, Trash2, UserRound } from "lucide-react";
import { giftStyles, giftStyleLabels, type GiftSettings as GiftSettingsValue, type GiftRecipient } from "@/lib/wedding-gifts";
import { IMAGE_ACCEPT } from "@/lib/wedding-images";
import { ImageUploadQueue, useImageUploads } from "./ImageUploadQueue";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";
import { FeatureEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { localizeDefaultGift } from "@/lib/i18n/default-wedding";

function GiftTextInput({ value, onChange, maxLength, multiline = false, display = (text) => text }: { value: string; onChange: (value: string) => void; maxLength: number; multiline?: boolean; display?: (text: string) => string }) {
  const [text, setText] = useState(value);
  const props = { value: display(text), maxLength, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setText(event.target.value); onChange(event.target.value); } };
  return multiline ? <textarea {...props} /> : <input {...props} />;
}

function RecipientSettings({ side, recipient, onChange, onUpload }: { side: "bride" | "groom"; recipient: GiftRecipient; onChange: (side: "bride" | "groom", patch: Partial<GiftRecipient>) => boolean; onUpload: (side: "bride" | "groom", field: "avatar" | "qrImage", file: File) => Promise<void> }) {
  const { t } = useAppLocale();
  const name = side === "bride" ? "Cô dâu" : "Chú rể";
  return <div className="gift-recipient-settings" role="group" aria-label={name}>
    <details open>
      <summary><UserRound size={17} aria-hidden="true" /><span>{name}</span><ChevronDown size={17} aria-hidden="true" /></summary>
      <div className="gift-recipient-fields">
        <label className="gift-settings-check"><input type="checkbox" checked={recipient.enabled} onChange={(event) => onChange(side, { enabled: event.target.checked })} /> <span><T text={"Hiện người nhận"} /> {name.toLowerCase()}</span></label>
        {recipient.enabled && <>
          {([["name", "Tên người nhận"], ["bankName", "Ngân hàng"], ["accountHolder", "Chủ tài khoản"], ["accountNumber", "Số tài khoản"]] as const).map(([field, label]) => <label className="gift-settings-field" key={field}><T text={label} /><GiftTextInput value={recipient[field]} maxLength={field === "accountNumber" ? 80 : field === "accountHolder" ? 150 : 120} onChange={(text) => onChange(side, { [field]: text })} /></label>)}
          {(["avatar", "qrImage"] as const).map((field) => {
            const label = field === "avatar" ? "Ảnh đại diện" : "Ảnh QR ngân hàng";
            return <div className="gift-image-field" key={field}>
              <span><T text={label} /></span>
              {recipient[field] && <div className={`gift-upload-preview gift-upload-${field}`}><ModulePhoto image={{ src: recipient[field], alt: field === "avatar" ? "Ảnh đại diện đã chọn" : "Ảnh QR đã chọn", crop: "contain", aspectRatio: 1, focalX: 50, focalY: 50 }} /></div>}
              <div className="gift-image-actions">
                <label className="gift-upload-button">
                  {recipient[field] ? <RefreshCw size={15} aria-hidden="true" /> : <ImagePlus size={15} aria-hidden="true" />}
                  <span>{recipient[field] ? t("Thay ảnh") : t("Tải ảnh lên")}</span>
                  <input type="file" aria-label={label} accept={IMAGE_ACCEPT} onChange={(event) => { const file = event.target.files?.[0]; if (file) void onUpload(side, field, file); event.target.value = ""; }} />
                </label>
                {recipient[field] && <button type="button" aria-label={`Bỏ ${field === "avatar" ? "ảnh đại diện" : "ảnh QR"}`} title={`Bỏ ${field === "avatar" ? "ảnh đại diện" : "ảnh QR"}`} onClick={() => onChange(side, { [field]: null })}><Trash2 size={15} aria-hidden="true" /><span><T text={"Bỏ ảnh"} /></span></button>}
              </div>
            </div>;
          })}
        </>}
      </div>
    </details>
  </div>;
}

export function GiftSettings({ value, onChange, contentLocale = "vi" }: { value: GiftSettingsValue; onChange: (value: GiftSettingsValue) => boolean; demo: boolean; contentLocale?: "vi" | "en" }) {
  const { t } = useAppLocale();
  const locale = contentLocale;
  const uploads = useImageUploads();
  const current = useRef(value);
  useEffect(() => { current.current = value; }, [value]);
  const change = useRef(onChange);
  useEffect(() => { change.current = onChange; }, [onChange]);
  const updateRecipient = (side: "bride" | "groom", patch: Partial<GiftRecipient>) => {
    const latest = current.current;
    return change.current({ ...latest, recipients: { ...latest.recipients, [side]: { ...latest.recipients[side], ...patch } } });
  };
  const upload = async (side: "bride" | "groom", field: "avatar" | "qrImage", file: File) => {
    if (uploads.busy) return;
    await uploads.upload([file], (_, id) => updateRecipient(side, { [field]: id }));
  };
  return <section className="gift-settings" aria-label={t("Cài đặt quà mừng cưới")}>
    <div inert={uploads.busy}>
    <div className="gift-settings-group">
      <h3><T text={"Thiết lập hộp quà"} /> <FeatureEntitlementLabel feature="weddingGiftQr" /></h3>
      <p className="form-hint"><T text={"Chỉ hiện mã sau khi khách mở hộp quà. Ảnh lưu trên thiết bị, không tải lên máy chủ."} /></p>
      <label className="gift-settings-check"><input type="checkbox" checked={value.enabled} onChange={(event) => onChange({ ...value, enabled: event.target.checked })} /> <span><T text={"Bật phần quà mừng cưới"} /></span></label>
      {value.enabled && <>
      <label className="gift-settings-field"><T text={"Tiêu đề hộp quà"} /><GiftTextInput value={value.heading} display={(heading) => localizeDefaultGift({ ...value, heading }, locale).heading} maxLength={150} onChange={(heading) => onChange({ ...current.current, heading, customText: { ...current.current.customText, heading: true } })} /></label>
      <label className="gift-settings-field"><T text={"Lời nhắn hộp quà"} /><GiftTextInput value={value.description} display={(description) => localizeDefaultGift({ ...value, description }, locale).description} maxLength={1000} multiline onChange={(description) => onChange({ ...current.current, description, customText: { ...current.current.customText, description: true } })} /></label>
      <label className="gift-settings-field"><T text={"Kiểu hộp quà"} /><select value={value.style} onChange={(event) => { const style = giftStyles.find((item) => item === event.target.value); if (style) onChange({ ...value, style }); }}>{giftStyles.map((style) => <option key={style} value={style}><T text={giftStyleLabels[style]} /></option>)}</select></label>
      <label className="gift-settings-check"><input type="checkbox" checked={value.animation} onChange={(event) => onChange({ ...value, animation: event.target.checked })} /> <span><T text={"Hiệu ứng mở hộp quà"} /></span></label>
      </>}
    </div>
    {value.enabled && (["bride", "groom"] as const).map((side) => <RecipientSettings key={side} side={side} recipient={value.recipients[side]} onChange={updateRecipient} onUpload={upload} />)}
    <p className="form-hint"><T text="JPEG, PNG, WebP hoặc HEIC/HEIF, tối đa 50 MB/ảnh; ảnh lớn được tối ưu trước khi lưu. Giữ nguyên mã và khoảng trắng quanh QR. Hãy quét thử bằng ứng dụng ngân hàng để xác minh nội dung. Thiệp phát hành chỉ hiện người nhận có đầy đủ thông tin và ảnh QR." /></p>
    </div>
    <ImageUploadQueue queue={uploads} />
  </section>;
}
