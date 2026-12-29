import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Smartphone } from "lucide-react";
import { getTemplate, templates } from "@/lib/catalog";
import { SiteShell } from "@/components/site-shell";
import { TemplateDetailActions } from "@/components/template-detail-actions";
import { DetailLivePreview } from "@/components/templates/DetailLivePreview";
import { TemplateCollection } from "@/components/template-collection";
import { Suspense } from "react";
import { DetailPrice, DetailThemeProvider, DetailThemeSwatches } from "@/components/templates/template-theme";
import { T } from "@/components/i18n/LocaleProvider";
import { pageMetadata } from "@/lib/seo";
import { Breadcrumbs, GuideLinks } from "@/components/seo/Editorial";
import { getTemplatePackage } from "@/lib/catalog";

export function generateStaticParams() { return templates.map(({ slug }) => ({ slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const template = getTemplate((await params).slug);
  if (!template) notFound();
  if (template.slug === "the-reunion") return pageMetadata(`/templates/${template.slug}`, "The Reunion — Thiệp họp lớp",
    `${template.description} Chỉnh lớp, trường, niên khóa và lịch họp lớp. Xuất bản từ Basic.`, template.image);
  return pageMetadata(`/templates/${template.slug}`, `Mẫu thiệp cưới ${template.name} – Phong cách ${template.category.toLowerCase()}`,
    `${template.description} Xem mẫu thiệp cưới ${template.name}, chỉnh ảnh và nội dung; xuất bản từ gói ${getTemplatePackage(template.slug).name}.`, template.image);
}
async function TemplateDetailContent({ params }: { params: Promise<{ slug: string }> }) {
  const template = getTemplate((await params).slug);
  if (!template) notFound();
  if (template.slug === "the-reunion") return <main id="main-content" className="container detail-page">
    <Link className="text-link back-link" href="/templates"><ArrowLeft size={16} />Bộ sưu tập thiệp</Link>
    <DetailThemeProvider template={template}><div className="template-detail-grid">
      <div className="detail-cover"><DetailLivePreview template={template} /></div>
      <div className="detail-copy"><div className="section-note">Họp lớp · Basic</div><h1>{template.name}</h1><p>{template.description}</p>
        <DetailThemeSwatches template={template} /><div className="detail-price">Từ <DetailPrice price={template.price} /></div>
        <TemplateDetailActions template={template} /><div className="detail-features">{["Tên lớp, trường & niên khóa", "Lịch họp lớp & bản đồ địa điểm", "Album ảnh & thông tin ban liên lạc", "Basic: tiếng Việt, không RSVP hay sổ lưu bút"].map((item) => <span key={item}><Check size={16} />{item}</span>)}</div>
      </div></div></DetailThemeProvider>
  </main>;
  return <main id="main-content" className="container detail-page">
    <Breadcrumbs items={[{ label: "Cardora", href: "/" }, { label: "Thiệp cưới online", href: "/thiep-cuoi-online" },
      { label: "Mẫu thiệp cưới", href: "/templates" }, { label: template.name, href: `/templates/${template.slug}` }]} />
    <Link className="text-link back-link" href="/templates"><ArrowLeft size={16} /> <T text="Bộ sưu tập thiệp" /></Link>
    <Suspense fallback={<header className="seo-intro"><h1>{template.name}</h1><p>{template.description}</p>
      <Link href={`/demo/${template.slug}`} className="button">Xem demo {template.name}</Link></header>}>
    <DetailThemeProvider template={template}><div className="template-detail-grid"><div className="detail-cover"><DetailLivePreview template={template} /></div><div className="detail-copy"><div className="section-note"><T text={template.category} /></div><h1>{template.name}</h1><p><T text={template.description} /></p><DetailThemeSwatches template={template} /><div className="detail-price"><T text="Từ" /> <DetailPrice price={template.price} /><small><T text="Trải nghiệm demo miễn phí" /></small></div><TemplateDetailActions template={template} /><div className="detail-features">{["Bố cục riêng, tối ưu trên điện thoại", "Giới thiệu cô dâu, chú rể & chuyện tình yêu", "Album ảnh & đếm ngược ngày cưới", "Lễ nhà trai, nhà gái & bản đồ địa điểm", "Xác nhận tham dự & sổ lưu bút", "Mã QR minh họa & nhạc nền tùy chọn"].map((item) => <span key={item}><Check size={16} /><T text={item} /></span>)}</div><p className="detail-hint"><Smartphone size={17} /> <T text="Bản xem trước trực tiếp với khung điện thoại." /></p></div></div></DetailThemeProvider></Suspense>
    <section className="seo-template-context" lang="vi"><div><h2>Thiệp cưới {template.name}: {template.category.toLowerCase()} và riêng biệt</h2>
      <p>{template.description} Bạn có thể thử mẫu trên điện thoại và máy tính, thay tên, ảnh và thông tin buổi lễ trước khi quyết định xuất bản.</p>
      <p>Mẫu này bắt đầu từ gói {getTemplatePackage(template.slug).name}. Nhạc, album, lịch cưới và bản đồ có từ Basic. RSVP và quản lý khách mời cần Premium trở lên; song ngữ Anh – Việt cần Luxury.</p>
      <p><Link href="/pricing">Xem giá và quyền lợi xuất bản</Link>{" · "}<Link href="/thiep-cuoi-online">Hướng dẫn chọn và tạo thiệp cưới online</Link></p></div>
      <div className="seo-template-image"><Image src={template.image} fill sizes="(max-width: 700px) 100vw, 360px" alt={`Ảnh minh họa thiệp cưới ${template.name}, phong cách ${template.category.toLowerCase()}`} /></div>
    </section>
    <GuideLinks slugs={["phong-cach-thiep-cuoi-online", "cach-tao-thiep-cuoi-online"]} />
    <section className="related-templates"><h2><T text="Có thể bạn cũng thích" /></h2><TemplateCollection featured exclude={template.slug} previewEnabled={false} /></section></main>;
}
export default async function TemplateDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  return <SiteShell><Suspense fallback={<main className="container detail-page" role="status">Đang mở mẫu thiệp…</main>}><TemplateDetailContent params={params} /></Suspense></SiteShell>;
}
