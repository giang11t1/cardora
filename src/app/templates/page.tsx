import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { TemplateCollection } from "@/components/template-collection";
import { Entrance } from "@/components/ui";
import { T } from "@/components/i18n/LocaleProvider";
import { pageMetadata } from "@/lib/seo";
import { SeoDiscoveryLinks } from "@/components/seo/Editorial";

export const metadata: Metadata = pageMetadata("/templates", "Mẫu thiệp online Cardora – Online invitation templates",
  "Khám phá trọn bộ mẫu thiệp online Cardora, từ thiệp cưới đến những lời mời đặc biệt. Explore Cardora's complete collection of wedding and special occasion invitations.");
export default function TemplatesPage() {
  return <SiteShell><main id="main-content" className="container marketplace"><Entrance className="marketplace-heading"><div className="section-note"><T text="Một lời mời mang dấu ấn của bạn" /></div><h1><T text="Tìm thấy sắc riêng" /><br /><T text="cho lời mời của bạn." /></h1><p><T text="Khám phá toàn bộ thiết kế Cardora — từ thiệp cưới đến những dịp đáng nhớ." /></p></Entrance><TemplateCollection /><div className="marketplace-note"><span>♡</span><p><T text="Mỗi mẫu được chăm chút cho lời mời thật riêng." /><br /><T text="Hãy mở bản xem trước để cảm nhận từng thiết kế." /></p></div><SeoDiscoveryLinks /></main></SiteShell>;
}
