import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTemplate, templates } from "@/lib/catalog";
import { weddingForTemplate } from "@/lib/wedding";
import { Suspense } from "react";
import { WeddingDemoRoute } from "@/components/wedding/WeddingDemoRoute";
import { ReunionDemoRoute } from "@/components/reunion/ReunionExperience";

export function generateStaticParams() { return templates.map(({ slug }) => ({ template: slug })); }
export async function generateMetadata({ params }: { params: Promise<{ template: string }> }): Promise<Metadata> {
  const template = getTemplate((await params).template);
  if (template?.slug === "the-reunion") return { title: "The Reunion — Thiệp họp lớp", robots: { index: false, follow: false } };
  const couple = template && weddingForTemplate(template).couple;
  return { title: template && couple ? `Thiệp cưới demo — ${couple.groom.name} & ${couple.bride.name} | ${template.name}` : "Không tìm thấy thiệp", robots: { index: false, follow: false } };
}
async function DemoPageContent({ params }: { params: Promise<{ template: string }> }) {
  const template = getTemplate((await params).template);
  if (!template) notFound();
  if (template.slug === "the-reunion") return <ReunionDemoRoute />;
  return <WeddingDemoRoute template={template} wedding={weddingForTemplate(template)} />;
}
export default function DemoPage({ params }: { params: Promise<{ template: string }> }) {
  return <Suspense fallback={null}><DemoPageContent params={params} /></Suspense>;
}
