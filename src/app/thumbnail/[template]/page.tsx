import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getTemplate, templates } from "@/lib/catalog";
import { weddingForTemplate } from "@/lib/wedding";
import { ThumbnailInvitation } from "@/components/templates/ThumbnailInvitation";
import { ReunionExperience } from "@/components/reunion/ReunionExperience";
import { defaultReunionContent } from "@/lib/reunion-content";

export const metadata = { robots: { index: false, follow: false } };
export function generateStaticParams() { return templates.map(({ slug }) => ({ template: slug })); }

async function ThumbnailPageContent({ params }: { params: Promise<{ template: string }> }) {
  const template = getTemplate((await params).template);
  if (!template) notFound();
  if (template.slug === "the-reunion") return <ReunionExperience content={defaultReunionContent()} preview />;
  return <ThumbnailInvitation template={template} wedding={weddingForTemplate(template)} />;
}

export default function ThumbnailPage({ params }: { params: Promise<{ template: string }> }) {
  return <Suspense fallback={null}><ThumbnailPageContent params={params} /></Suspense>;
}
