import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { TemplateCollection } from "@/components/template-collection";
import { Entrance } from "@/components/ui";
import { T } from "@/components/i18n/LocaleProvider";
import { pageMetadata } from "@/lib/seo";
import { SeoDiscoveryLinks } from "@/components/seo/Editorial";

export const metadata: Metadata = pageMetadata("/templates", "Mẫu thiệp cưới đẹp – Bộ sưu tập Cardora",
  "Khám phá 10 mẫu thiệp cưới Cardora: truyền thống, tối giản và sang trọng. Xem demo từng mẫu, so sánh phong cách và thử chỉnh sửa trước khi xuất bản.");
export default function TemplatesPage() {
  return <SiteShell><main id="main-content" className="container marketplace"><Entrance className="marketplace-heading"><div className="section-note"><T text="Một lời mời mang dấu ấn của bạn" /></div><h1><T text="Tìm thấy sắc riêng" /><br /><T text="cho ngày chung đôi." /></h1><p><T text="Mười thiết kế, mười nhịp điệu riêng. Cùng một tình yêu dành cho những điều đẹp." /></p></Entrance><TemplateCollection /><div className="marketplace-note"><span>♡</span><p><T text="Mọi mẫu đều có album ảnh, lịch trình, RSVP và sổ lưu bút." /><br /><T text="Hãy mở bản xem trước để cảm nhận từng thiết kế." /></p></div><SeoDiscoveryLinks /></main></SiteShell>;
}
