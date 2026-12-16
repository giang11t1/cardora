import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { TemplateCollection } from "@/components/template-collection";
import { Entrance } from "@/components/ui";

export const metadata: Metadata = { title: "Bộ sưu tập thiệp cưới" };
export default function TemplatesPage() {
  return <SiteShell><main id="main-content" className="container marketplace"><Entrance className="marketplace-heading"><div className="section-note">Một lời mời mang dấu ấn của bạn</div><h1>Tìm thấy sắc riêng<br />cho ngày chung đôi.</h1><p>Chín thiết kế, chín nhịp điệu riêng. Cùng một tình yêu dành cho những điều đẹp.</p></Entrance><TemplateCollection /><div className="marketplace-note"><span>♡</span><p>Mọi mẫu đều có album ảnh, lịch trình, RSVP và sổ lưu bút.<br />Hãy mở bản xem trước để cảm nhận từng thiết kế.</p></div></main></SiteShell>;
}
