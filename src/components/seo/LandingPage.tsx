import { notFound } from "next/navigation";
import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { Breadcrumbs, EditorialSections, GuideLinks, PublishingSummary, SeoDiscoveryLinks, SeoTemplates } from "@/components/seo/Editorial";
import { seoLandings } from "@/lib/seo-content";
export default function LandingPage({ slug }: { slug: string }) {
  const page = seoLandings.find((item) => item.slug === slug);
  if (!page) notFound();
  return <SiteShell><main id="main-content" className="container seo-page" lang="vi">
    <Breadcrumbs items={[{ label: "Cardora", href: "/" }, { label: page.title, href: `/${page.slug}` }]} />
    <header className="seo-intro"><h1>{page.heading}</h1><p>{page.intro}</p>
      <Link href="/templates" className="button">Chọn mẫu và thử tạo thiệp miễn phí</Link></header>
    <EditorialSections sections={page.sections} /><SeoTemplates slugs={page.templates} />
    <PublishingSummary /><GuideLinks slugs={page.articles} /><SeoDiscoveryLinks />
  </main></SiteShell>;
}
