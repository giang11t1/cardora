import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, CalendarCheck, Languages, Mail, Music2 } from "lucide-react";
import { T } from "@/components/i18n/LocaleProvider";
import "./home-editorial.css";

const categories = [
  { href: "/thiep-cuoi-online", icon: Mail, title: "Thiệp cưới online", description: "Lời mời mang câu chuyện của hai bạn." },
  { href: "/thiep-cuoi-song-ngu", icon: Languages, title: "Thiệp cưới song ngữ", description: "Gửi lời mời đến khách gần xa." },
  { href: "/thiep-cuoi-online-co-nhac", icon: Music2, title: "Thiệp cưới có nhạc", description: "Thêm giai điệu cho ngày đặc biệt." },
  { href: "/thiep-cuoi-online-rsvp", icon: CalendarCheck, title: "Thiệp cưới có xác nhận tham dự (RSVP)", description: "Dễ dàng theo dõi hồi đáp của khách." },
];

const articles = [
  { href: "/cam-nang/cach-tao-thiep-cuoi-online", image: "/images/flowers.jpg", category: "Thiết kế thiệp", title: "Cách tạo thiệp cưới online đẹp và chuyên nghiệp", description: "Chọn mẫu, chuẩn bị nội dung và tạo lời mời của riêng bạn." },
  { href: "/cam-nang/thiep-cuoi-online-la-gi", image: "/images/ceremony.jpg", category: "Bắt đầu", title: "Thiệp cưới online là gì? Chi phí tạo thiệp cưới điện tử", description: "Tìm hiểu thiệp cưới website và lựa chọn phù hợp." },
  { href: "/cam-nang/cach-gui-thiep-cuoi-online", image: "/images/couple.jpg", category: "Chia sẻ lời mời", title: "Cách gửi thiệp cưới online qua Zalo và Messenger", description: "Chuẩn bị đường dẫn và lời nhắn trước khi gửi đến khách." },
];

export function HomeEditorial() {
  return <div className="container home-editorial">
    <section className="home-discovery" aria-labelledby="home-discovery-title">
      <div className="home-discovery-intro">
        <h2 id="home-discovery-title"><T text="Thiệp mời online, dấu ấn riêng của bạn" /></h2>
        <p><T text="Tự tay thiết kế thiệp cưới online tinh tế, gửi lời mời yêu thương và lưu giữ những khoảnh khắc đáng nhớ cùng Cardora." /></p>
      </div>
      <div className="home-discovery-grid">
        {categories.map(({ href, icon: Icon, title, description }) => <Link className="home-discovery-card" href={href} key={href}>
          <div className="home-discovery-card-top"><Icon size={22} strokeWidth={1.4} aria-hidden="true" /><ArrowUpRight size={17} aria-hidden="true" /></div>
          <h3><T text={title} /></h3><p><T text={description} /></p>
        </Link>)}
      </div>
    </section>
    <section className="home-journal" aria-labelledby="home-journal-title">
      <div className="home-journal-heading"><div><span className="home-journal-eyebrow">CARDORA JOURNAL</span><h2 id="home-journal-title"><T text="Cẩm nang ngày cưới" /></h2><p><T text="Một chút cảm hứng cho ngày hạnh phúc." /></p></div></div>
      <div className="home-journal-grid">
        {articles.map((article) => <article className="home-journal-card" key={article.href}><Link className="home-journal-link" href={article.href}>
          <div className="home-journal-image"><Image src={article.image} alt="" fill sizes="(max-width: 767px) 140px, (max-width: 1023px) 33vw, 400px" /></div>
          <div className="home-journal-copy"><span><T text={article.category} /></span><h3><T text={article.title} /></h3><p><T text={article.description} /></p><span className="home-journal-read"><T text="Đọc bài viết" /> <ArrowUpRight size={15} aria-hidden="true" /></span></div>
        </Link></article>)}
      </div>
      <Link className="home-journal-all" href="/cam-nang"><T text="Xem tất cả bài viết" /> <ArrowUpRight size={16} aria-hidden="true" /></Link>
    </section>
  </div>;
}
