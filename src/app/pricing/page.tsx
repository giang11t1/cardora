import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SiteShell } from "@/components/site-shell";
import { PricingCards } from "@/components/pricing";
import { T } from "@/components/i18n/LocaleProvider";
import { pageMetadata } from "@/lib/seo";
import { SeoDiscoveryLinks } from "@/components/seo/Editorial";

export const metadata: Metadata = pageMetadata("/pricing", "Bảng giá thiệp cưới online – Basic, Premium, Luxury",
  "So sánh giá Cardora: Basic 129.000đ, Premium 249.000đ và Luxury 349.000đ. Xem thời hạn, giới hạn ảnh, RSVP và song ngữ; thử thiết kế miễn phí.");
export default function PricingPage() {
  return <SiteShell><main id="main-content" className="container pricing-page"><div className="center-heading"><div className="section-note"><T text="Một khoản nhỏ cho ngày thật lớn" /></div><h1><T text="Gửi lời mời," /><br /><T text="giữ trọn yêu thương." /></h1><p><T text="Ba lựa chọn cho ngày vui của bạn. Giá một lần, không phí ẩn." /></p></div><PricingCards /><p className="pricing-note"><T text={process.env.NODE_ENV === "production" ? "Trải nghiệm bản demo miễn phí. Chọn gói và thanh toán qua payOS khi xuất bản." : "Bản demo miễn phí. Thanh toán trong môi trường phát triển chỉ dành cho kiểm thử."} /></p><div className="pricing-assurance"><h2><T text="Chưa biết chọn gói nào?" /></h2><p><T text="Hãy bắt đầu từ một mẫu bạn thích. Không cần tài khoản, không cần thẻ thanh toán." /></p><Link className="button" href="/templates"><T text="Trải nghiệm bộ sưu tập" /> <ArrowUpRight size={17} /></Link></div><SeoDiscoveryLinks /></main></SiteShell>;
}
