import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { TemplateCategoryPage } from "@/components/template-category-page";
import { reunionEnabled } from "@/lib/catalog";
import { pageMetadata } from "@/lib/seo";

const reunionMetadata = pageMetadata(
  "/templates/reunion",
  "Mẫu thiệp họp lớp online – Reunion invitations | Cardora",
  "Mời thầy cô và bạn cũ trở về trong một tấm thiệp họp lớp online. Invite classmates and teachers back with a personal reunion invitation.",
  "/images/reunion/courtyard.webp",
);

export const metadata: Metadata = reunionEnabled
  ? reunionMetadata
  : { ...reunionMetadata, robots: { index: false, follow: false } };

export default function ReunionTemplatesPage() {
  if (!reunionEnabled) notFound();
  return <SiteShell><TemplateCategoryPage category="reunion" /></SiteShell>;
}
