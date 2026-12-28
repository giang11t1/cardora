import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, CalendarCheck, Check, Languages, Mail, Music2 } from "lucide-react";
import { T } from "@/components/i18n/LocaleProvider";
import { TemplateCover } from "@/components/template-card";
import { currency, templates } from "@/lib/catalog";
import { publishingPackages } from "@/config/publishing-packages";
import { guideArticles, seoLandings, type EditorialSection } from "@/lib/seo-content";
import { siteOrigin } from "@/lib/site-metadata";
import "./editorial.css";

const photos: Record<string, string> = {
  "thiep-cuoi-online": "/images/wedding-hero.jpg",
  "thiep-cuoi-song-ngu": "/images/moonlit-editorial/couple.webp",
  "thiep-cuoi-online-co-nhac": "/images/table.jpg",
  "thiep-cuoi-online-rsvp": "/images/ceremony.jpg",
  "cach-tao-thiep-cuoi-online": "/images/flowers.jpg",
  "thiep-cuoi-online-la-gi": "/images/ceremony.jpg",
  "cach-gui-thiep-cuoi-online": "/images/couple.jpg",
  "thiep-cuoi-song-ngu-anh-viet": "/images/moonlit-editorial/couple.webp",
  "quan-ly-khach-moi-rsvp": "/images/table.jpg",
  "phong-cach-thiep-cuoi-online": "/images/celebration.jpg",
};

export function Breadcrumbs({ items }: { items: { label: string; href: string }[] }) {
  const structured = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem", position: index + 1, name: item.label, item: new URL(item.href, siteOrigin).href,
    })),
  };
  return <><nav className="seo-breadcrumbs" aria-label="Đường dẫn trang"><ol>
    {items.map((item, index) => <li key={item.href}>{index === items.length - 1
      ? <span aria-current="page">{item.label}</span> : <Link href={item.href}>{item.label}</Link>}</li>)}
  </ol></nav><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }} /></>;
}

export function EditorialHero({ title, intro, slug, breadcrumbs, article = false }: {
  title: string; intro: string; slug: string; breadcrumbs: { label: string; href: string }[]; article?: boolean;
}) {
  return <header className="editorial-hero">
    <div className="editorial-hero-copy">
      <Breadcrumbs items={breadcrumbs} />
      <span className="editorial-kicker">{article ? "Cardora Journal" : "Cardora Weddings"}</span>
      <h1>{title}</h1><p>{intro}</p>
      {!article && <Link href="/templates" className="button"><T text="Tạo thiệp miễn phí" /> <ArrowUpRight size={17} aria-hidden="true" /></Link>}
    </div>
    <div className="editorial-hero-image"><Image src={photos[slug] ?? "/images/flowers.jpg"} alt={article ? "Cảm hứng chuẩn bị thiệp cưới" : "Ảnh cưới và cảm hứng cho lời mời của hai bạn"} fill sizes="(max-width: 767px) 100vw, 50vw" priority /></div>
  </header>;
}

export function EditorialSections({ sections, article = false }: { sections: EditorialSection[]; article?: boolean }) {
  return <div className={`seo-prose${article ? " seo-prose-article" : " seo-prose-landing"}`}>{sections.map((section, index) => <section id={`section-${index + 1}`} key={section.heading}>
    <h2>{section.heading}</h2><div>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    {section.points && <ul>{section.points.map((point) => <li key={point}>{point}</li>)}</ul>}</div>
  </section>)}</div>;
}

export function ArticleTableOfContents({ sections }: { sections: EditorialSection[] }) {
  return <aside className="editorial-toc"><details open><summary><T text="Trong bài viết này" /></summary>
    <nav aria-label="Nội dung bài viết"><ol>{sections.map((section, index) => <li key={section.heading}><a href={`#section-${index + 1}`}>{section.heading}</a></li>)}</ol></nav>
  </details></aside>;
}

export function SeoTemplates({ slugs }: { slugs: string[] }) {
  return <section className="seo-recommendations"><div className="editorial-section-heading"><div><span className="editorial-kicker">Cardora collection</span><h2><T text="Mẫu thiệp để bắt đầu" /></h2></div><Link href="/templates"><T text="Khám phá mẫu thiệp" /> <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
    <div className="seo-template-grid">
      {templates.filter((template) => slugs.includes(template.slug)).map((template) => <article className="seo-template-card" key={template.slug}>
        <Link href={`/templates/${template.slug}`} className="seo-template-cover" aria-label={`Xem mẫu thiệp ${template.name}`}><TemplateCover template={template} /></Link>
        <div className="seo-template-copy"><span><T text={template.category} /></span><h3><Link href={`/templates/${template.slug}`}>{template.name}</Link></h3>
          <p><T text={template.description} /></p><div className="seo-template-bottom"><strong><T text="Từ" /> {currency(template.price)}</strong>
          <Link href={`/templates/${template.slug}`}><T text="Xem mẫu thiệp" /> <ArrowUpRight size={15} aria-hidden="true" /></Link></div></div>
      </article>)}
    </div>
  </section>;
}

export function GuideLinks({ slugs, hub = false }: { slugs?: string[]; hub?: boolean }) {
  return <section className="seo-recommendations"><div className="editorial-section-heading"><div><span className="editorial-kicker">Cardora Journal</span><h2><T text="Cẩm nang thiệp cưới" /></h2></div>{!hub && <Link href="/cam-nang"><T text="Xem tất cả bài viết" /> <ArrowUpRight size={16} aria-hidden="true" /></Link>}</div>
    <div className="seo-guide-grid">
      {guideArticles.filter((article) => !slugs || slugs.includes(article.slug)).map((article) => <article key={article.slug}>
        <Link className="seo-guide-card" href={`/cam-nang/${article.slug}`}>
          <div className="seo-guide-image"><Image src={photos[article.slug]} alt="" fill sizes="(max-width: 600px) 45vw, (max-width: 1000px) 50vw, 400px" /></div>
          <div className="seo-guide-copy"><h3><T text={article.title} /></h3><p><T text={article.description} /></p><span><T text="Đọc bài viết" /> <ArrowUpRight size={15} aria-hidden="true" /></span></div>
        </Link>
      </article>)}
    </div>
  </section>;
}

const discoveryIcons = [Mail, Languages, Music2, CalendarCheck];
export function SeoDiscoveryLinks({ current }: { current?: string }) {
  return <nav className="seo-discovery" aria-label="Khám phá thiệp cưới online">
    <h2><T text="Chọn lời mời theo nhu cầu" /></h2><ul>{seoLandings.map((page, index) => ({ page, Icon: discoveryIcons[index] })).filter(({ page }) => page.slug !== current).map(({ page, Icon }) => <li key={page.slug}>
      <Link href={`/${page.slug}`}><Icon size={20} strokeWidth={1.5} aria-hidden="true" /><span>{page.title}</span><ArrowUpRight size={16} aria-hidden="true" /></Link>
    </li>)}<li><Link href="/templates"><Mail size={20} aria-hidden="true" /><span><T text="Khám phá bộ sưu tập mẫu thiệp cưới" /></span><ArrowUpRight size={16} aria-hidden="true" /></Link></li>
      {current !== "cam-nang" && <li><Link href="/cam-nang"><Mail size={20} aria-hidden="true" /><span><T text="Cẩm nang tạo thiệp và chuẩn bị khách mời" /></span><ArrowUpRight size={16} aria-hidden="true" /></Link></li>}
      <li><Link href="/pricing"><Mail size={20} aria-hidden="true" /><span><T text="So sánh giá và quyền lợi xuất bản" /></span><ArrowUpRight size={16} aria-hidden="true" /></Link></li></ul>
  </nav>;
}

export function PublishingSummary() {
  return <section className="seo-pricing"><div className="editorial-section-heading"><div><span className="editorial-kicker">Cardora</span><h2><T text="Thử thiết kế miễn phí, chọn gói khi xuất bản" /></h2></div><Link href="/pricing"><T text="Xem bảng giá thiệp cưới và điều kiện từng gói" /> <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
    <p>Demo giúp bạn chọn mẫu và thử chỉnh sửa trước khi đăng nhập, thanh toán và xuất bản thiệp công khai. Giá gói thanh toán một lần, không tự động gia hạn.</p>
    <div className="seo-price-grid">{publishingPackages.map((plan) => <article className={`seo-price-card${plan.id === "premium" ? " is-featured" : ""}`} key={plan.id}>
      <h3>{plan.name}</h3><strong>{currency(plan.price)}</strong><p>{plan.validity} · tối đa {plan.photoLimit} ảnh</p>
      <ul>{plan.features.map((feature) => <li key={feature}><Check size={15} aria-hidden="true" /><T text={feature} /></li>)}</ul>
    </article>)}</div>
  </section>;
}

export function ContentCTA() {
  return <section className="editorial-cta"><div><span className="editorial-kicker">Cardora Weddings</span><h2><T text="Mỗi chuyện tình đều xứng đáng có một lời mời thật riêng." /></h2>
    <p><T text="Tự tay thiết kế thiệp cưới mang dấu ấn của hai bạn cùng Cardora." /></p></div>
    <div className="editorial-cta-actions"><Link href="/templates" className="button"><T text="Tạo thiệp miễn phí" /> <ArrowUpRight size={17} aria-hidden="true" /></Link>
      <Link href="/templates" className="editorial-cta-secondary"><T text="Khám phá mẫu thiệp" /></Link></div>
  </section>;
}
