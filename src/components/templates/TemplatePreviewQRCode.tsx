"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { isLocalOrigin, standaloneDemoUrl } from "@/lib/preview-message-types";
import { T, useAppLocale } from "../i18n/LocaleProvider";
import { publicSiteOrigin } from "@/lib/site-metadata";

export function TemplatePreviewQRCode({ slug, origin }: { slug: string; origin: string }) {
  const { t } = useAppLocale();
  const [status, setStatus] = useState("");
  let url: string;
  try { url = standaloneDemoUrl(slug, publicSiteOrigin(origin)); }
  catch { return <p className="form-error" role="alert"><T text="NEXT_PUBLIC_SITE_URL không hợp lệ. Cần một địa chỉ HTTP hoặc HTTPS công khai." /></p>; }
  return <div className="live-preview-qr"><QRCodeSVG value={url} size={112} marginSize={3} title={t("Quét mã mở demo thiệp cưới")} /><div><h3><T text="Mang lời mời lên điện thoại" /></h3><p><T text="Quét mã để mở toàn bộ mẫu thiệp." /></p><button className="text-link" onClick={async () => {
    try { await navigator.clipboard.writeText(url); setStatus("Đã sao chép link demo."); }
    catch { setStatus("Không sao chép được. Hãy sao chép địa chỉ bên dưới."); }
  }}><Copy size={14} /> <T text="Sao chép link demo" /></button></div><a className="live-demo-address" href={url} target="_blank" rel="noopener noreferrer">{url}</a>{isLocalOrigin(url) && <p className="live-local-warning"><T text="Bạn đang dùng localhost. Thiết bị khác không mở được mã QR này; cấu hình NEXT_PUBLIC_SITE_URL bằng địa chỉ phát triển có thể truy cập từ bên ngoài." /></p>}<p role="status">{t(status)}</p></div>;
}
