import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import { currency, plans } from "@/lib/catalog";

export function PricingCards() {
  return <><div className="free-plan"><div><span>Bắt đầu không cần thanh toán</span><h3>Thử trước. Yêu rồi hãy chọn.</h3><p>Chỉnh sửa mọi mẫu, tạo lời mời theo tên khách và trải nghiệm RSVP trên thiết bị của bạn.</p></div><Link className="button button-outline" href="/templates">Tạo thiệp miễn phí <ArrowUpRight size={16} /></Link></div><div className="pricing-grid">{plans.map((plan) => <article className={`price-card ${plan.popular ? "popular" : ""}`} key={plan.name}>
    {plan.popular && <span className="popular-label">Cho ngày vui trọn vẹn</span>}
    <h3>{plan.name}</h3><p>{plan.description}</p><div className="price">{currency(plan.price)}<span>/ website</span></div>
    <Link className={`button ${plan.popular ? "" : "button-outline"}`} href="/templates">Khám phá mẫu phù hợp <ArrowUpRight size={16} /></Link>
    <ul>{plan.features.map((feature) => <li key={feature}><Check size={16} />{feature}</li>)}</ul>
  </article>)}</div></>;
}
