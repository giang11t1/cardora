import { SiteShell } from "@/components/site-shell";
import { Breadcrumbs, GuideLinks, SeoDiscoveryLinks } from "@/components/seo/Editorial";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata("/cam-nang", "Cẩm nang thiệp cưới online và chuẩn bị khách mời",
  "Hướng dẫn tạo thiệp cưới, chọn phong cách, so sánh chi phí, gửi qua Zalo, chuẩn bị song ngữ và quản lý RSVP dựa trên tính năng thực tế của Cardora.");

export default function GuideHub() {
  return <SiteShell><main id="main-content" className="container seo-page" lang="vi">
    <Breadcrumbs items={[{ label: "Cardora", href: "/" }, { label: "Cẩm nang", href: "/cam-nang" }]} />
    <header className="seo-intro"><h1>Từ lời mời đẹp đến một ngày cưới được chuẩn bị chu đáo.</h1>
      <p>Cẩm nang Cardora giúp bạn chọn mẫu, viết nội dung và gửi thiệp đúng cách. Các hướng dẫn phân biệt rõ trải nghiệm demo và thiệp đã xuất bản, để bạn biết bước nào cần làm trước khi mời khách thật.</p></header>
    <GuideLinks /><SeoDiscoveryLinks />
  </main></SiteShell>;
}
