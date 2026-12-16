import Link from "next/link";
import { ArrowDown, ArrowUpRight, CalendarHeart, Heart, Images, MapPin, MessageCircleHeart, Music2, Smartphone, WandSparkles } from "lucide-react";
import { SiteShell } from "@/components/site-shell";
import { Photo } from "@/components/ui";
import { TemplateCollection } from "@/components/template-collection";
import { TemplateCover } from "@/components/template-card";
import { PricingCards } from "@/components/pricing";
import { EditorDemonstration, GuestInvitationDemonstration, RsvpManagementDemonstration } from "@/components/product-demos";
import { templates } from "@/lib/catalog";
import { TemplatePreviewTrigger } from "@/components/templates/TemplatePreviewProvider";
import { HeroMotion } from "@/components/hero-motion";

const features = [
  { icon: Smartphone, title: "Đẹp trong lòng bàn tay", text: "Lời mời được chăm chút từ màn hình điện thoại đến máy tính." },
  { icon: Images, title: "Lưu những mùa yêu", text: "Một album ảnh và câu chuyện từ ngày gặp gỡ đến lời hẹn trọn đời." },
  { icon: CalendarHeart, title: "Hẹn ngày chung vui", text: "Đếm ngược, lịch trình và thông tin riêng cho hai gia đình." },
  { icon: MapPin, title: "Dễ dàng tìm đến", text: "Địa chỉ và bản đồ rõ ràng, để khách mời không lỡ hẹn." },
  { icon: MessageCircleHeart, title: "Giữ lại lời thương", text: "Xác nhận tham dự và sổ lưu bút, để lời chúc còn ở lại." },
  { icon: Music2, title: "Một giai điệu riêng", text: "Nhạc nền khách chủ động bật, cùng mã quà cưới minh họa an toàn." },
];
const faqs = [
  ["Tạo thiệp miễn phí có cần đăng ký không?", "Bạn có thể chọn mẫu, thử editor và lưu bản demo ngay trên trình duyệt, không cần tài khoản hay thẻ thanh toán. Website chưa được xuất bản công khai."],
  ["Mình có thể sửa những gì trên thiệp?", "Bạn có thể đổi thông tin buổi lễ, tên hai bạn, địa điểm và các phần hiển thị. Bàn thiết kế còn cho phép kéo chữ, đổi kiểu chữ, màu giấy, ảnh, cỡ chữ, xoay và sắp xếp lớp trên trang bìa."],
  ["Lời mời có hiển thị đúng tên từng khách không?", "Có. Bản demo tạo link với tên khách trong URL để hiển thị lời chào riêng. Chỉ dùng tên hư cấu khi thử; link không đồng bộ dữ liệu thiệp giữa các thiết bị và chưa gửi tin nhắn tự động."],
  ["Danh sách RSVP có phải dữ liệu khách thật không?", "Không. Bạn có thể xem dữ liệu minh họa hoặc phản hồi đã thử gửi trên chính trình duyệt này. Chưa có máy chủ để nhận phản hồi từ người khác."],
  ["Làm thế nào để xuất bản thiệp?", process.env.NODE_ENV === "production" ? "Bạn có thể trải nghiệm miễn phí, sau đó chọn gói và thanh toán qua payOS để xuất bản thiệp." : "Bản demo miễn phí. Thanh toán trong môi trường phát triển chỉ dành cho kiểm thử."],
];

export default function Home() {
  return <SiteShell><main id="main-content">
    <section className="studio-hero">
      <div className="studio-hero-background" aria-hidden="true"><Photo src="/images/wedding-hero.jpg" alt="" preload sizes="100vw" /></div>
      <div className="studio-hero-light" aria-hidden="true" />
      <div className="studio-hero-petals" aria-hidden="true"><span /><span /><span /></div>
      <HeroMotion />
      <div className="container studio-hero-inner">
        <div className="studio-hero-copy"><span className="studio-kicker"><Heart size={15} strokeWidth={1.4} /> Một lời mời, thật nhiều yêu thương</span>
          <h1><span>Ngày mình chung đôi,</span>{" "}<em>gửi bằng một lời mời riêng.</em></h1>
          <p>Không chỉ là thiệp cưới. Là câu chuyện của hai bạn, những lời thương và một ngày đáng nhớ — được gửi gắm trong một website thật đẹp.</p>
          <div className="studio-hero-actions"><Link href="/templates" className="button">Tạo thiệp miễn phí <ArrowUpRight size={18} /></Link><Link href="#collection" className="hero-secondary-link">Khám phá mẫu thiệp <ArrowUpRight size={18} /></Link></div>
        </div>
        <div className="studio-hero-composition">
          <div className="hero-invitation-float"><div className="hero-invitation-tilt">
            <div className="hero-envelope-back" aria-hidden="true" />
            <div className="hero-envelope-flap" aria-hidden="true" />
            <div className="hero-card-secondary"><TemplatePreviewTrigger className="hero-letter hero-letter-secondary" template={templates[1]}><TemplateCover template={templates[1]} /></TemplatePreviewTrigger></div>
            <div className="hero-card-main"><TemplatePreviewTrigger className="hero-letter hero-letter-main" template={templates[2]}><TemplateCover template={templates[2]} /></TemplatePreviewTrigger></div>
            <div className="hero-envelope-front" aria-hidden="true"><span className="hero-wax-seal"><Heart size={20} strokeWidth={1.2} /></span></div>
          </div></div>
        </div>
      </div>
      <a className="hero-scroll" href="#collection"><span>Khám phá thêm</span><ArrowDown size={16} /></a>
    </section>
    <div className="studio-promise-strip"><div className="container"><span><Heart size={18} strokeWidth={1.2} /> Mang dấu ấn của bạn</span><span><Smartphone size={18} strokeWidth={1.2} /> Thiết kế cho điện thoại</span><span><WandSparkles size={18} strokeWidth={1.2} /> Tự tay chỉnh sửa</span><span><MessageCircleHeart size={18} strokeWidth={1.2} /> Kết nối người thương</span></div></div>
    <section className="studio-section container" id="collection"><div className="studio-section-heading"><div><span className="studio-kicker">Bộ sưu tập Cardora</span><h2>Tình yêu có nhiều sắc.<br />Lời mời cũng thế.</h2></div><div><p>Truyền thống, thanh lịch hay nhẹ nhàng như một lá thư. Tìm phong cách đồng điệu với hai bạn.</p><Link className="text-link" href="/templates">Khám phá bộ sưu tập <ArrowUpRight size={17} /></Link></div></div><TemplateCollection featured /></section>
    <section className="popular-story" id="about"><div className="container popular-story-grid"><div className="popular-story-visual"><TemplatePreviewTrigger template={templates[1]}><TemplateCover template={templates[1]} /></TemplatePreviewTrigger><span className="popular-story-caption">Mẫu nổi bật trong bộ sưu tập</span></div><div><span className="studio-kicker">Lựa chọn được yêu thích</span><h2>Một lời hẹn,<br />vượt qua thời gian.</h2><p>The Eternity dành cho những cặp đôi yêu vẻ đẹp thanh lịch. Ảnh cưới tràn màn hình, typography tinh tế và những khoảng lặng để cảm xúc tự kể chuyện.</p><span className="handwritten">Đẹp nhất là khi có nhau.</span><div className="popular-story-actions"><TemplatePreviewTrigger template={templates[1]} className="button button-outline">Xem mẫu The Eternity <ArrowUpRight size={16} /></TemplatePreviewTrigger><Link href="/editor/the-eternity" className="text-link">Tạo thiệp với mẫu này</Link></div><small>“Được yêu thích” là nhãn tuyển chọn demo, không phải thống kê khách hàng.</small></div></div></section>
    <section className="studio-section container" id="how-it-works"><div className="studio-centered-heading"><span className="studio-kicker">Từ lời hẹn đến lời mời</span><h2>Ba bước nhỏ. Một ngày thật lớn.</h2></div><div className="studio-steps">{[
      ["Chọn sắc riêng", "Xem mẫu trên điện thoại hoặc máy tính. Tìm một thiết kế hợp với hai bạn.", "/templates", "Chọn một mẫu"],
      ["Viết câu chuyện", "Thêm thông tin buổi lễ. Kéo, chỉnh và chăm chút trang bìa theo cách bạn muốn.", "/editor/dear-love", "Thử editor"],
      ["Mời người mình thương", "Trải nghiệm lời mời riêng theo tên khách và theo dõi các hồi đáp demo.", "/#guest-invitations", "Thử lời mời riêng"],
    ].map(([title, text, href, label], index) => <article key={title}><span className="studio-step-number">{index + 1}</span><h3>{title}</h3><p>{text}</p><Link href={href} className="text-link">{label} <ArrowUpRight size={15} /></Link></article>)}</div></section>
    <EditorDemonstration />
    <GuestInvitationDemonstration />
    <RsvpManagementDemonstration />
    <section className="studio-section studio-features" id="features"><div className="container"><div className="studio-centered-heading"><span className="studio-kicker">Đủ đầy cho một ngày đáng nhớ</span><h2>Những điều nhỏ,<br />làm nên sự trọn vẹn.</h2></div><div className="studio-features-grid">{features.map(({ icon: Icon, title, text }) => <article key={title}><Icon size={27} strokeWidth={1.15} /><div><h3>{title}</h3><p>{text}</p></div></article>)}</div></div></section>
    <section className="studio-section container" id="pricing"><div className="studio-centered-heading"><span className="studio-kicker">Thử miễn phí, chọn khi sẵn sàng</span><h2>Một khoản nhỏ.<br />Một kỷ niệm thật dài.</h2><p>{process.env.NODE_ENV === "production" ? "Chọn gói phù hợp khi bạn sẵn sàng xuất bản thiệp." : "Các gói dự kiến cho ngày Cardora mở xuất bản. Hôm nay, cứ thoải mái thử và sáng tạo."}</p></div><PricingCards /><p className="pricing-note">{process.env.NODE_ENV === "production" ? "Thanh toán một lần · Không tự động gia hạn" : "Chưa mở bán · Không nhận thanh toán · Không tự động gia hạn"}</p></section>
    <section className="faq-section container" id="faq"><div><span className="studio-kicker">Để bạn thêm yên tâm</span><h2>Điều bạn<br />muốn biết.</h2><p>Một vài câu trả lời trước<br />khi bắt đầu lời mời của mình.</p></div><div className="faq-list">{faqs.map(([question, answer]) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div></section>
    <section className="studio-final-cta"><div className="container"><Heart size={30} strokeWidth={1} /><span className="handwritten">Ngày đẹp nhất, đang chờ.</span><h2>Bắt đầu lời mời<br />của hai bạn.</h2><p>Chọn một mẫu, thêm một chút yêu thương. Còn lại, để Cardora cùng bạn chăm chút.</p><Link href="/templates" className="button">Tạo thiệp miễn phí <ArrowUpRight size={18} /></Link><small>Không cần tài khoản. Không cần thanh toán.</small></div></section>
  </main></SiteShell>;
}
