"use client";

import { InvitationText } from "../InvitationText";

import { useState } from "react";
import { Copy, Download, Heart } from "lucide-react";
import { configuredRecipient, type GiftRecipient } from "@/lib/wedding-gifts";
import { localImageRepository } from "@/lib/wedding-images";
import { ModulePhoto } from "../modules/ModulePhoto";
import { useInvitationLocale, T } from "@/components/i18n/LocaleProvider";

export function WeddingGiftRecipientCard({ recipient, side, demo, preview = false }: { recipient: GiftRecipient; side: "bride" | "groom"; demo: boolean; preview?: boolean }) {
  const { t } = useInvitationLocale();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const download = async () => {
    if (!recipient.qrImage || busy) return;
    setBusy(true); setNotice("");
    let url: string | undefined;
    try {
      let blob: Blob;
      if (recipient.qrImage.startsWith("local-image:")) blob = await localImageRepository.read(recipient.qrImage);
      else {
        const response = await fetch(recipient.qrImage);
        if (!response.ok) throw new Error("Không tải được ảnh QR. Hãy thử lại.");
        blob = await response.blob();
      }
      if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type)) throw new Error("Định dạng ảnh QR không hợp lệ.");
      url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = `cardora-qr-${side}.${blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1]}`;
      document.body.append(link); link.click(); link.remove();
      setNotice("Đã tải ảnh QR gốc.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Không tải được ảnh QR."); }
    finally { if (url) URL.revokeObjectURL(url); setBusy(false); }
  };
  return <article className="gift-recipient-card" aria-label={t(side === "bride" ? "Quà mừng cô dâu" : "Quà mừng chú rể")}>
    <header>{recipient.avatar && <div className="gift-recipient-avatar" data-invitation-image-id={`gift:${side}:avatar`}><ModulePhoto image={{ src: recipient.avatar, alt: `Ảnh ${recipient.name}`, crop: "cover", aspectRatio: 1, focalX: 50, focalY: 50 }} eager /></div>}<div><span>{t(side === "bride" ? "Cô dâu" : "Chú rể")}</span><InvitationText as="h3" textId={`gift:${side}:name`} binding={`gift:${side}:name`}>{recipient.name}</InvitationText></div></header>
    {recipient.qrImage ? <div className="gift-recipient-qr" data-invitation-image-id={`gift:${side}:qr`}><ModulePhoto image={{ src: recipient.qrImage, alt: `Ảnh QR do chủ thiệp cung cấp cho ${recipient.name}`, crop: "contain", aspectRatio: 1, focalX: 50, focalY: 50 }} eager /></div> :
      <div className="gift-demo-placeholder"><Heart size={38} strokeWidth={1} /><strong>{t(preview ? "Chưa có ảnh QR" : "Minh họa không thanh toán")}</strong><span>{t(preview ? "Thêm ảnh QR trong cài đặt quà mừng." : "Không có mã chuyển khoản")}</span></div>}
    {preview && !configuredRecipient(recipient) && <p className="gift-card-notice"><T text="Hãy bổ sung thông tin người nhận và ảnh QR để hoàn thiện hộp quà." /></p>}
    <dl><div><InvitationText as="dt" textId={`gift:${side}:bank-label`}>Ngân hàng</InvitationText><InvitationText as="dd" textId={`gift:${side}:bank`} binding={`gift:${side}:bankName`}>{recipient.bankName || t("Chưa cung cấp")}</InvitationText></div><div><InvitationText as="dt" textId={`gift:${side}:holder-label`}>Chủ tài khoản</InvitationText><InvitationText as="dd" textId={`gift:${side}:holder`} binding={`gift:${side}:accountHolder`}>{recipient.accountHolder || t("Chưa cung cấp")}</InvitationText></div><div><InvitationText as="dt" textId={`gift:${side}:number-label`}>Số tài khoản</InvitationText><InvitationText as="dd" textId={`gift:${side}:number`} binding={`gift:${side}:accountNumber`}>{recipient.accountNumber || t("Chưa cung cấp")}</InvitationText></div></dl>
    <div className="gift-recipient-actions"><button type="button" disabled={!recipient.accountNumber} onClick={async () => {
      try { await navigator.clipboard.writeText(recipient.accountNumber); setNotice("Đã sao chép số tài khoản."); }
      catch { setNotice("Không sao chép được. Hãy chọn số tài khoản phía trên để sao chép thủ công."); }
    }}><Copy size={16} /><T text="Sao chép số tài khoản" /></button><button type="button" disabled={!recipient.qrImage || busy} onClick={() => void download()}><Download size={16} />{t(busy ? "Đang tải…" : "Tải ảnh QR")}</button></div>
    <p className="gift-card-notice">{t(demo ? "Thiệp demo · Không thực hiện chuyển khoản thử nghiệm." : "Kiểm tra ngân hàng, người nhận và số tiền trong ứng dụng trước khi chuyển khoản.")}</p>
    <p role="status">{t(notice)}</p>
  </article>;
}
