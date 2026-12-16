import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTemplate, templates } from "@/lib/catalog";
import { weddingForTemplate } from "@/lib/wedding";
import { Suspense } from "react";
import { WeddingDemoRoute } from "@/components/wedding/WeddingDemoRoute";

export function generateStaticParams() { return templates.map(({ slug }) => ({ template: slug })); }
export async function generateMetadata({ params }: { params: Promise<{ template: string }> }): Promise<Metadata> {
  const template = getTemplate((await params).template);
  return { title: template ? `Thiệp cưới demo — ${template.name}` : "Không tìm thấy thiệp", robots: { index: false, follow: false } };
}
async function DemoPageContent({ params }: { params: Promise<{ template: string }> }) {
  const template = getTemplate((await params).template);
  if (!template) notFound();
  return <WeddingDemoRoute template={template} wedding={weddingForTemplate(template)} />;
}
export default function DemoPage({ params }: { params: Promise<{ template: string }> }) {
  return <Suspense fallback={<p role="status">Đang mở lời mời…</p>}><DemoPageContent params={params} /></Suspense>;
}
