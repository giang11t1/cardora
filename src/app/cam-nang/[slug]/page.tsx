import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { Breadcrumbs, EditorialSections, GuideLinks, SeoTemplates } from "@/components/seo/Editorial";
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
    <Breadcrumbs items={[{ label: "Cardora", href: "/" }, { label: "Cẩm nang", href: "/cam-nang" },
      { label: article.title, href: `/cam-nang/${slug}` }]} />
    <header className="seo-intro"><h1>{article.title}</h1><p>{article.intro}</p></header>
    <EditorialSections sections={article.sections} />
    <p><Link href={`/${article.landing}`}>{seoLandings.find((page) => page.slug === article.landing)!.title}</Link>
      {" · "}<Link href="/pricing">So sánh các gói xuất bản Cardora</Link></p>
    <SeoTemplates slugs={article.templates} /><Link href="/templates" className="button">Chọn mẫu thiệp và thử chỉnh sửa</Link>
    <GuideLinks slugs={guideArticles.filter((item) => item.slug !== slug).slice(0, 3).map((item) => item.slug)} />
  </article></main></SiteShell>;
}
