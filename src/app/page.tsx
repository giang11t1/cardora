import Link from "next/link";
import { ArrowDown, ArrowUpRight, CalendarHeart, CircleDollarSign, Clock3, Heart, HeartHandshake, Images, MapPin, MessageCircleHeart, Music2, Smartphone, UsersRound, WandSparkles } from "lucide-react";
import { SiteShell } from "@/components/site-shell";
import { Photo } from "@/components/ui";
import { TemplateCollection } from "@/components/template-collection";
import { TemplateCover } from "@/components/template-card";
import { PricingCards } from "@/components/pricing";
import { EditorDemonstration, GuestInvitationDemonstration, RsvpManagementDemonstration } from "@/components/product-demos";
import { templates } from "@/lib/catalog";
import { TemplatePreviewTrigger } from "@/components/templates/TemplatePreviewProvider";
import { HeroMotion } from "@/components/hero-motion";
import { T } from "@/components/i18n/LocaleProvider";
import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { GuideLinks, SeoDiscoveryLinks } from "@/components/seo/Editorial";

export const metadata: Metadata = {
  ...pageMetadata("/", "Thiệp Mời Online Đẹp – Tự Tạo Thiệp Cưới Online",
    "Tự tạo thiệp mời online đẹp với Cardora: chỉnh ảnh, nhạc, lịch cưới và bản đồ. Thử miễn phí; xuất bản từ 129.000đ, RSVP từ Premium, song ngữ với Luxury."),
  title: { absolute: "Thiệp Mời Online Đẹp – Tự Tạo Thiệp Cưới Online | Cardora" },
};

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
  ["Danh sách RSVP có phải dữ liệu khách thật không?", "Demo chỉ dùng để thử phản hồi trên trình duyệt. Với thiệp đã xuất bản còn hiệu lực, gói Premium hoặc Luxury và RSVP được bật, khách có thể gửi xác nhận tham dự; bạn xem và xuất danh sách trong phần quản lý khách mời."],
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
        <div className="studio-hero-copy"><span className="studio-kicker"><Heart size={15} strokeWidth={1.4} /> <T text="Một lời mời, thật nhiều yêu thương" /></span>
          <h1><span><T text="Thiệp mời online," /></span>{" "}<em><T text="gửi trọn lời hẹn của bạn." /></em></h1>
          <p><T text="Không chỉ là thiệp cưới. Là câu chuyện của hai bạn, những lời thương và một ngày đáng nhớ — được gửi gắm trong một website thật đẹp." /></p>
          <div className="studio-hero-actions"><Link href="/templates" className="button"><T text="Tạo thiệp miễn phí" /> <ArrowUpRight size={18} /></Link><Link href="#collection" className="hero-secondary-link"><T text="Khám phá mẫu thiệp" /> <ArrowUpRight size={18} /></Link></div>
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
      <a className="hero-scroll" href="#collection"><span><T text="Khám phá thêm" /></span><ArrowDown size={16} /></a>
    </section>
    <div className="studio-promise-strip"><div className="container"><span><Heart size={18} strokeWidth={1.2} /> <T text="Mang dấu ấn của bạn" /></span><span><Smartphone size={18} strokeWidth={1.2} /> <T text="Thiết kế cho điện thoại" /></span><span><WandSparkles size={18} strokeWidth={1.2} /> <T text="Tự tay chỉnh sửa" /></span><span><MessageCircleHeart size={18} strokeWidth={1.2} /> <T text="Kết nối người thương" /></span></div></div>
    <section className="studio-section container" id="collection"><div className="studio-section-heading"><div><span className="studio-kicker"><T text="Bộ sưu tập Cardora" /></span><h2><T text="Tình yêu có nhiều sắc." /><br /><T text="Lời mời cũng thế." /></h2></div><div><p><T text="Truyền thống, thanh lịch hay nhẹ nhàng như một lá thư. Tìm phong cách đồng điệu với hai bạn." /></p><Link className="text-link" href="/templates"><T text="Khám phá bộ sưu tập" /> <ArrowUpRight size={17} /></Link></div></div><TemplateCollection featured /></section>
    <section className="popular-story" id="about"><div className="container popular-story-grid"><div className="popular-story-visual"><TemplatePreviewTrigger template={templates[1]}><TemplateCover template={templates[1]} /></TemplatePreviewTrigger><span className="popular-story-caption"><T text="Mẫu nổi bật trong bộ sưu tập" /></span></div><div><span className="studio-kicker"><T text="Lựa chọn được yêu thích" /></span><h2><T text="Một lời hẹn," /><br /><T text="vượt qua thời gian." /></h2><p><T text="The Eternity dành cho những cặp đôi yêu vẻ đẹp thanh lịch. Ảnh cưới tràn màn hình, typography tinh tế và những khoảng lặng để cảm xúc tự kể chuyện." /></p><span className="handwritten"><T text="Đẹp nhất là khi có nhau." /></span><div className="popular-story-actions"><TemplatePreviewTrigger template={templates[1]} className="button button-outline"><T text="Xem mẫu The Eternity" /> <ArrowUpRight size={16} /></TemplatePreviewTrigger><Link href="/editor/the-eternity" className="text-link"><T text="Tạo thiệp với mẫu này" /></Link></div><small><T text="“Được yêu thích” là nhãn tuyển chọn demo, không phải thống kê khách hàng." /></small></div></div></section>
    <section className="studio-section container" id="how-it-works"><div className="studio-centered-heading"><span className="studio-kicker"><T text="Từ lời hẹn đến lời mời" /></span><h2><T text="Ba bước nhỏ. Một ngày thật lớn." /></h2></div><div className="studio-steps">{[
      ["Chọn sắc riêng", "Xem mẫu trên điện thoại hoặc máy tính. Tìm một thiết kế hợp với hai bạn.", "/templates", "Chọn một mẫu"],
      ["Viết câu chuyện", "Thêm thông tin buổi lễ. Kéo, chỉnh và chăm chút trang bìa theo cách bạn muốn.", "/editor/dear-love", "Thử editor"],
      ["Mời người mình thương", "Trải nghiệm lời mời riêng theo tên khách và theo dõi các hồi đáp demo.", "/#guest-invitations", "Thử lời mời riêng"],
    ].map(([title, text, href, label], index) => <article key={title}><span className="studio-step-number">{index + 1}</span><h3><T text={title} /></h3><p><T text={text} /></p><Link href={href} className="text-link"><T text={label} /> <ArrowUpRight size={15} /></Link></article>)}</div></section>
    <EditorDemonstration />
    <GuestInvitationDemonstration />
    <RsvpManagementDemonstration />
    <section className="studio-section studio-features" id="features"><div className="container"><div className="studio-centered-heading"><span className="studio-kicker"><T text="Đủ đầy cho một ngày đáng nhớ" /></span><h2><T text="Những điều nhỏ," /><br /><T text="làm nên sự trọn vẹn." /></h2></div><div className="studio-features-grid">{features.map(({ icon: Icon, title, text }) => <article key={title}><Icon size={27} strokeWidth={1.15} /><div><h3><T text={title} /></h3><p><T text={text} /></p></div></article>)}</div></div></section>
    <section className="studio-section container" id="pricing"><div className="studio-centered-heading"><span className="studio-kicker"><T text="Thử miễn phí, chọn khi sẵn sàng" /></span><h2><T text="Một khoản nhỏ." /><br /><T text="Một kỷ niệm thật dài." /></h2><p><T text={process.env.NODE_ENV === "production" ? "Chọn gói phù hợp khi bạn sẵn sàng xuất bản thiệp." : "Các gói dự kiến cho ngày Cardora mở xuất bản. Hôm nay, cứ thoải mái thử và sáng tạo."} /></p></div><PricingCards /><p className="pricing-note"><T text={process.env.NODE_ENV === "production" ? "Thanh toán một lần · Không tự động gia hạn" : "Chưa mở bán · Không nhận thanh toán · Không tự động gia hạn"} /></p></section>
    <section className="home-partner container" id="partner"><div className="home-partner-panel">
      <div className="home-partner-copy"><span className="home-partner-mark"><HeartHandshake size={20} aria-hidden="true" /> Cardora Partner</span>
        <h2><T text="Cùng Cardora tạo nên những ngày vui." /></h2>
        <p><T text="Dành cho Studio cưới và đối tác muốn mang những lời mời đẹp đến nhiều cặp đôi hơn." /></p>
        <Link href="/partner-start" prefetch={false} className="home-partner-cta"><T text="Trở thành đối tác" /><ArrowUpRight size={18} aria-hidden="true" /></Link>
        <small><T text="Đăng ký miễn phí · Cardora xét duyệt từng đơn" /></small>
      </div>
      <div className="home-partner-benefits">{([
        [CircleDollarSign, "Nhận hoa hồng", "Theo dõi hoa hồng từ các giao dịch đủ điều kiện."],
        [UsersRound, "Quản lý thiệp và khách hàng", "Tạo thiệp và theo dõi khách hàng trong cùng một nơi."],
        [Clock3, "Yêu cầu rút tiền", "Cardora sẽ phản hồi yêu cầu rút tiền trong vòng 48 giờ."],
      ] as const).map(([Icon, title, description]) => <div key={title}><span><Icon size={21} aria-hidden="true" /></span><div><h3><T text={title} /></h3><p><T text={description} /></p></div></div>)}</div>
    </div></section>
    <section className="faq-section container" id="faq"><div><span className="studio-kicker"><T text="Để bạn thêm yên tâm" /></span><h2><T text="Điều bạn" /><br /><T text="muốn biết." /></h2><p><T text="Một vài câu trả lời trước" /><br /><T text="khi bắt đầu lời mời của mình." /></p></div><div className="faq-list">{faqs.map(([question, answer]) => <details key={question}><summary><T text={question} /><span>+</span></summary><p><T text={answer} /></p></details>)}</div></section>
    <section className="container seo-home-content" lang="vi"><h2>Thiệp mời online cho ngày vui, bắt đầu từ thiệp cưới</h2>
      <p>Cardora hiện tập trung vào thiệp cưới dạng website: chọn mẫu, thêm tên và ảnh, chỉnh lịch trình cùng địa chỉ rồi xuất bản một đường dẫn để gửi cho khách. Bộ sưu tập có phong cách truyền thống, tối giản và sang trọng. Mẫu sinh nhật và họp lớp chưa được cung cấp; bạn không cần chọn nhầm một mẫu cưới cho sự kiện khác.</p>
      <p>Thử thiết kế miễn phí trước khi đăng nhập và thanh toán. Basic từ 129.000đ có nhạc, album và bản đồ; Premium 249.000đ thêm RSVP và quản lý khách mời; Luxury 349.000đ hỗ trợ song ngữ Anh – Việt. <Link href="/pricing">Xem giá, thời hạn và giới hạn ảnh của từng gói</Link>.</p>
      <SeoDiscoveryLinks /><GuideLinks slugs={["cach-tao-thiep-cuoi-online", "thiep-cuoi-online-la-gi", "cach-gui-thiep-cuoi-online"]} />
    </section>
    <section className="studio-final-cta"><div className="container"><Heart size={30} strokeWidth={1} /><span className="handwritten"><T text="Ngày đẹp nhất, đang chờ." /></span><h2><T text="Bắt đầu lời mời" /><br /><T text="của hai bạn." /></h2><p><T text="Chọn một mẫu, thêm một chút yêu thương. Còn lại, để Cardora cùng bạn chăm chút." /></p><Link href="/templates" className="button"><T text="Tạo thiệp miễn phí" /> <ArrowUpRight size={18} /></Link><small><T text="Không cần tài khoản. Không cần thanh toán." /></small></div></section>
  </main></SiteShell>;
}
