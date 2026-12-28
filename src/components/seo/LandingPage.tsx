import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ContentCTA, EditorialHero, EditorialSections, GuideLinks, PublishingSummary, SeoDiscoveryLinks, SeoTemplates } from "@/components/seo/Editorial";
import { seoLandings } from "@/lib/seo-content";
export default function LandingPage({ slug }: { slug: string }) {
  const page = seoLandings.find((item) => item.slug === slug);
  if (!page) notFound();
  return <SiteShell><main id="main-content" className="container seo-page" lang="vi">
    <EditorialHero title={page.heading} intro={page.intro} slug={page.slug} breadcrumbs={[{ label: "Cardora", href: "/" }, { label: page.title, href: `/${page.slug}` }]} />
    <EditorialSections sections={page.sections} /><SeoTemplates slugs={page.templates} />
    <PublishingSummary /><GuideLinks slugs={page.articles} /><SeoDiscoveryLinks current={page.slug} /><ContentCTA />
  </main></SiteShell>;
}
