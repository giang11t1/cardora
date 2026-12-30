import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { TemplateCollection } from "@/components/template-collection";
import { T } from "@/components/i18n/LocaleProvider";
import { siteOrigin } from "@/lib/site-metadata";

type TemplateCategoryPageProps = { category: "wedding" | "reunion" };

const categoryContent = {
  wedding: {
    path: "/templates/wedding",
    label: "Thiệp mời cưới",
    kicker: "Bộ sưu tập Cardora",
    title: "Lời mời cho ngày chung đôi",
    description: "Khám phá những mẫu thiệp cưới online từ thanh lịch, tối giản đến đậm nét truyền thống. Chọn phong cách phù hợp và bắt đầu câu chuyện của riêng hai bạn.",
    image: "/images/wedding-hero.jpg",
    imageAlt: "Thiệp cưới online Cardora",
    note: "Mỗi thiết kế được chăm chút để câu chuyện tình yêu của hai bạn thật riêng.",
    allTemplatesLabel: "Khám phá tất cả mẫu thiệp",
  },
  reunion: {
    path: "/templates/reunion",
    label: "Thiệp mời họp lớp",
    kicker: "Hẹn ngày trở về",
    title: "Gửi lời mời, nối lại thanh xuân",
    description: "Một tấm thiệp họp lớp lưu giữ những năm tháng dưới mái trường và hẹn thầy cô, bạn cũ cùng trở về. Tùy chỉnh thông tin lớp, trường và ngày gặp mặt trong The Reunion.",
    image: "/images/reunion/courtyard.webp",
    imageAlt: "Sân trường và những ký ức họp lớp",
    note: "The Reunion có thể xuất bản từ gói Basic; giới hạn và khả năng truy cập vẫn theo cấu hình phát hành hiện tại.",
    allTemplatesLabel: "Khám phá tất cả mẫu thiệp",
  },
} as const;

function CategoryBreadcrumbs({ category, label }: { category: "wedding" | "reunion"; label: string }) {
  const items = [
    { label: "Cardora", href: "/" },
    { label: "Tất cả mẫu thiệp", href: "/templates" },
    { label, href: `/templates/${category}` },
  ];
  const structured = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.label,
      item: new URL(item.href, siteOrigin).href,
    })),
  };
  return <>
    <nav className="seo-breadcrumbs" aria-label="Đường dẫn trang / Breadcrumb"><ol>
      {items.map((item, index) => <li key={item.href}>{index === items.length - 1
        ? <span aria-current="page"><T text={item.label} /></span>
        : <Link href={item.href}><T text={item.label} /></Link>}</li>)}
    </ol></nav>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }} />
  </>;
}

export function TemplateCategoryPage({ category }: TemplateCategoryPageProps) {
  const content = categoryContent[category];
  return <main id="main-content" className={`container marketplace template-category-page template-category-${category}`}>
    <CategoryBreadcrumbs category={category} label={content.label} />
    <header className="template-category-banner">
      <Image src={content.image} alt={content.imageAlt} fill sizes="(max-width: 800px) 100vw, 50vw" priority />
      <div className="template-category-banner-copy">
        <span className="section-note"><T text={content.kicker} /></span>
        <h1><T text={content.title} /></h1>
        <p><T text={content.description} /></p>
        <Link href="/templates" className="template-category-all-link"><T text={content.allTemplatesLabel} /><ArrowUpRight size={17} aria-hidden="true" /></Link>
      </div>
    </header>
    <section className="template-category-results" aria-label={content.label}>
      <div className="template-category-results-heading"><div><span className="section-note"><T text={content.label} /></span><h2><T text="Tìm mẫu thiệp phù hợp" /></h2></div></div>
      <TemplateCollection templateCategory={category} />
      <p className="template-category-note"><T text={content.note} /></p>
    </section>
  </main>;
}
