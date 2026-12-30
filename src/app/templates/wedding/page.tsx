import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { TemplateCategoryPage } from "@/components/template-category-page";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata(
  "/templates/wedding",
  "Mẫu thiệp cưới online – Wedding invitation templates | Cardora",
  "Khám phá mẫu thiệp cưới online Cardora từ thanh lịch, tối giản đến truyền thống. Explore elegant, minimal and traditional wedding invitation designs.",
  "/images/wedding-hero.jpg",
);

export default function WeddingTemplatesPage() {
  return <SiteShell><TemplateCategoryPage category="wedding" /></SiteShell>;
}
