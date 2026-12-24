import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { TemplateCollection } from "@/components/template-collection";
import { Entrance } from "@/components/ui";
import { T } from "@/components/i18n/LocaleProvider";
import { siteOrigin } from "@/lib/site-metadata";

export const metadata: Metadata = { title: "Bộ sưu tập thiệp cưới", alternates: { canonical: `${siteOrigin}/templates` }, openGraph: { url: `${siteOrigin}/templates` } };
export default function TemplatesPage() {
  return <SiteShell><main id="main-content" className="container marketplace"><Entrance className="marketplace-heading"><div className="section-note"><T text="Một lời mời mang dấu ấn của bạn" /></div><h1><T text="Tìm thấy sắc riêng" /><br /><T text="cho ngày chung đôi." /></h1><p><T text="Chín thiết kế, chín nhịp điệu riêng. Cùng một tình yêu dành cho những điều đẹp." /></p></Entrance><TemplateCollection /><div className="marketplace-note"><span>♡</span><p><T text="Mọi mẫu đều có album ảnh, lịch trình, RSVP và sổ lưu bút." /><br /><T text="Hãy mở bản xem trước để cảm nhận từng thiết kế." /></p></div></main></SiteShell>;
}
