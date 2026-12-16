import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Smartphone } from "lucide-react";
import { getTemplate, templates, currency } from "@/lib/catalog";
import { SiteShell } from "@/components/site-shell";
import { TemplateDetailActions } from "@/components/template-detail-actions";
import { DetailLivePreview } from "@/components/templates/DetailLivePreview";
import { TemplateCollection } from "@/components/template-collection";
import { Suspense } from "react";
import { DetailThemeProvider, DetailThemeSwatches } from "@/components/templates/template-theme";

export function generateStaticParams() { return templates.map(({ slug }) => ({ slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const template = getTemplate((await params).slug);
  return { title: template ? `Mẫu cưới ${template.name}` : "Không tìm thấy mẫu" };
}
async function TemplateDetailContent({ params }: { params: Promise<{ slug: string }> }) {
  const template = getTemplate((await params).slug);
  if (!template) notFound();
  return <DetailThemeProvider template={template}><main id="main-content" className="container detail-page"><Link className="text-link back-link" href="/templates"><ArrowLeft size={16} /> Bộ sưu tập thiệp</Link><div className="template-detail-grid"><div className="detail-cover"><DetailLivePreview template={template} /></div><div className="detail-copy"><div className="section-note">{template.category}</div><h1>{template.name}</h1><p>{template.description}</p><DetailThemeSwatches template={template} /><div className="detail-price">Từ {currency(template.price)}<small>Giá dự kiến · Trải nghiệm demo miễn phí</small></div><TemplateDetailActions template={template} /><div className="detail-features">{["Bố cục riêng, tối ưu trên điện thoại", "Giới thiệu cô dâu, chú rể & chuyện tình yêu", "Album ảnh & đếm ngược ngày cưới", "Lễ nhà trai, nhà gái & bản đồ địa điểm", "Xác nhận tham dự & sổ lưu bút", "Mã QR minh họa & nhạc nền tùy chọn"].map((item) => <span key={item}><Check size={16} />{item}</span>)}</div><p className="detail-hint"><Smartphone size={17} /> Bản xem trước trực tiếp với khung điện thoại.</p></div></div><section className="related-templates"><h2>Có thể bạn cũng thích</h2><TemplateCollection featured exclude={template.slug} previewEnabled={false} /></section></main></DetailThemeProvider>;
}
export default function TemplateDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  return <SiteShell><Suspense fallback={<p role="status">Đang mở mẫu thiệp…</p>}><TemplateDetailContent params={params} /></Suspense></SiteShell>;
}
