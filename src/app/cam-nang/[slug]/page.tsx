import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ArticleTableOfContents, ContentCTA, EditorialHero, EditorialSections, GuideLinks, SeoTemplates } from "@/components/seo/Editorial";
import { guideArticles, seoLandings } from "@/lib/seo-content";
import { pageMetadata } from "@/lib/seo";

export function generateStaticParams() { return guideArticles.map((article) => ({ slug: article.slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = guideArticles.find((item) => item.slug === slug);
  if (!article) notFound();
  return pageMetadata(`/cam-nang/${slug}`, article.title, article.description);
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = guideArticles.find((item) => item.slug === slug);
  if (!article) notFound();
  return <SiteShell><main id="main-content" className="container seo-page" lang="vi"><article>
    <EditorialHero title={article.title} intro={article.intro} slug={slug} article breadcrumbs={[{ label: "Cardora", href: "/" }, { label: "Cẩm nang", href: "/cam-nang" },
      { label: article.title, href: `/cam-nang/${slug}` }]} />
    <div className="editorial-article-layout"><ArticleTableOfContents sections={article.sections} /><div>
      <EditorialSections sections={article.sections} article />
      <p className="editorial-context"><Link href={`/${article.landing}`}>{seoLandings.find((page) => page.slug === article.landing)!.title}</Link>
        {" · "}<Link href="/pricing">So sánh các gói xuất bản Cardora</Link></p>
    </div></div>
    <SeoTemplates slugs={article.templates} />
    <GuideLinks slugs={guideArticles.filter((item) => item.slug !== slug).slice(0, 3).map((item) => item.slug)} />
    <ContentCTA />
  </article></main></SiteShell>;
}
