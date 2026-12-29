import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getTemplate, templates } from "@/lib/catalog";
import { EditorWorkspace } from "@/components/atelier/workspace";
import { DraftEditorLoader } from "@/components/atelier/DraftEditorLoader";
import { isDraftId } from "@/lib/wedding-drafts";
import { ReunionWorkspace } from "@/components/reunion/ReunionWorkspace";

export function generateStaticParams() { return templates.map(({ slug }) => ({ template: slug })); }
export const metadata: Metadata = { title: "Thiết kế thiệp miễn phí", robots: { index: false, follow: false } };
async function EditorPageContent({ params }: { params: Promise<{ template: string }> }) {
  const id = (await params).template;
  const template = getTemplate(id);
  if (isDraftId(id)) return <DraftEditorLoader id={id} />;
  if (!template) notFound();
  if (template.slug === "the-reunion") return <ReunionWorkspace />;
  return <EditorWorkspace template={template} />;
}
export default function EditorPage({ params }: { params: Promise<{ template: string }> }) {
  return <Suspense fallback={<main className="route-state" role="status">Đang mở trình chỉnh sửa…</main>}><EditorPageContent params={params} /></Suspense>;
}
