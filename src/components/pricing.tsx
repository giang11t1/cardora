"use client";

import Link from "next/link";
import { ArrowUpRight, Check, X } from "lucide-react";
import { currency, plans } from "@/lib/catalog";
import { T, useAppLocale } from "@/components/i18n/LocaleProvider";

export function PricingCards() {
  const { locale } = useAppLocale();
  return <><div className="free-plan"><div><span><T text="Bắt đầu không cần thanh toán" /></span><h3><T text="Thử trước. Yêu rồi hãy chọn." /></h3><p><T text="Chỉnh sửa mọi mẫu, tạo lời mời theo tên khách và trải nghiệm RSVP trên thiết bị của bạn." /></p></div><Link className="button button-outline" href="/templates"><T text="Tạo thiệp miễn phí" /> <ArrowUpRight size={16} /></Link></div><div className="pricing-grid">{plans.map((plan) => <article className={`price-card ${plan.popular ? "popular" : ""}`} key={plan.name}>
    {plan.popular && <span className="popular-label"><T text="Cho ngày vui trọn vẹn" /></span>}
    <h3><T text={plan.name} /></h3><p><T text={plan.description} /></p><div className="price">{currency(plan.price, locale)}<span>/ website</span></div>
    <Link className={`button ${plan.popular ? "" : "button-outline"}`} href="/templates"><T text="Khám phá mẫu phù hợp" /> <ArrowUpRight size={16} /></Link>
    <ul>{plan.features.map((feature) => <li key={feature}><Check size={16} /><T text={feature} /></li>)}{plan.id !== "luxury" && <li><X size={16} aria-hidden="true" /><T text="Không bao gồm thiệp cưới song ngữ Anh – Việt" /></li>}</ul>
  </article>)}</div></>;
}
