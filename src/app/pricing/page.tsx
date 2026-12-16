import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SiteShell } from "@/components/site-shell";
import { PricingCards } from "@/components/pricing";

export const metadata: Metadata = { title: "Bảng giá thiệp cưới" };
export default function PricingPage() {
  return <SiteShell><main id="main-content" className="container pricing-page"><div className="center-heading"><div className="section-note">Một khoản nhỏ cho ngày thật lớn</div><h1>Gửi lời mời,<br />giữ trọn yêu thương.</h1><p>Ba lựa chọn cho ngày vui của bạn. Giá một lần, không phí ẩn.</p></div><PricingCards /><p className="pricing-note">{process.env.NODE_ENV === "production" ? "Trải nghiệm bản demo miễn phí. Chọn gói và thanh toán qua payOS khi xuất bản." : "Bản demo miễn phí. Thanh toán trong môi trường phát triển chỉ dành cho kiểm thử."}</p><div className="pricing-assurance"><h2>Chưa biết chọn gói nào?</h2><p>Hãy bắt đầu từ một mẫu bạn thích. Không cần tài khoản, không cần thẻ thanh toán.</p><Link className="button" href="/templates">Trải nghiệm bộ sưu tập <ArrowUpRight size={17} /></Link></div></main></SiteShell>;
}
