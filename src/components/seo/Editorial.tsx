import Link from "next/link";
import { currency, templates } from "@/lib/catalog";
import { publishingPackages } from "@/config/publishing-packages";
import { guideArticles, seoLandings, type EditorialSection } from "@/lib/seo-content";
import { siteOrigin } from "@/lib/site-metadata";
import "./editorial.css";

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

export function EditorialSections({ sections }: { sections: EditorialSection[] }) {
  return <div className="seo-prose">{sections.map((section) => <section key={section.heading}>
    <h2>{section.heading}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    {section.points && <ul>{section.points.map((point) => <li key={point}>{point}</li>)}</ul>}
  </section>)}</div>;
}

export function SeoTemplates({ slugs }: { slugs: string[] }) {
  return <section className="seo-recommendations"><h2>Mẫu thiệp để bắt đầu</h2><div className="seo-template-grid">
    {templates.filter((template) => slugs.includes(template.slug)).map((template) => <article key={template.slug}>
      <p>{template.category}</p><h3><Link href={`/templates/${template.slug}`}>{template.name}</Link></h3>
      <p>{template.description}</p><p>Từ {currency(template.price)}</p>
      <Link href={`/templates/${template.slug}`}>Xem mẫu thiệp cưới {template.name}</Link>
    </article>)}
  </div></section>;
}

export function GuideLinks({ slugs }: { slugs?: string[] }) {
  return <section className="seo-recommendations"><h2>Cẩm nang thiệp cưới</h2><ul className="seo-link-list">
    {guideArticles.filter((article) => !slugs || slugs.includes(article.slug)).map((article) => <li key={article.slug}>
      <Link href={`/cam-nang/${article.slug}`}>{article.title}</Link><p>{article.description}</p>
    </li>)}
  </ul></section>;
}

export function SeoDiscoveryLinks() {
  return <nav className="seo-discovery" aria-label="Khám phá thiệp cưới online">
    <h2>Chọn lời mời theo nhu cầu</h2><ul>{seoLandings.map((page) => <li key={page.slug}>
      <Link href={`/${page.slug}`}>{page.title}</Link>
    </li>)}<li><Link href="/templates">Khám phá bộ sưu tập mẫu thiệp cưới</Link></li>
      <li><Link href="/cam-nang">Cẩm nang tạo thiệp và chuẩn bị khách mời</Link></li>
      <li><Link href="/pricing">So sánh giá và quyền lợi xuất bản</Link></li></ul>
  </nav>;
}

export function PublishingSummary() {
  return <section className="seo-pricing"><h2>Thử thiết kế miễn phí, chọn gói khi xuất bản</h2>
    <p>Demo giúp bạn chọn mẫu và thử chỉnh sửa trước khi đăng nhập, thanh toán và xuất bản thiệp công khai. Giá gói thanh toán một lần, không tự động gia hạn.</p>
    <dl>{publishingPackages.map((plan) => <div key={plan.id}><dt>{plan.name} · {currency(plan.price)}</dt>
      <dd>{plan.validity}, tối đa {plan.photoLimit} ảnh. {plan.features.join(". ")}.</dd></div>)}</dl>
    <Link href="/pricing">Xem bảng giá thiệp cưới và điều kiện từng gói</Link>
  </section>;
}
