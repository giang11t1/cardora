import type { MetadataRoute } from "next";
import { reunionEnabled, templates } from "@/lib/catalog";
import { siteOrigin } from "@/lib/site-metadata";
import { seoPublicPaths } from "@/lib/seo-content";

export default function sitemap(): MetadataRoute.Sitemap {
  const categoryPaths = ["/templates/wedding", ...(reunionEnabled ? ["/templates/reunion"] : [])];
  return ["/", "/templates", ...categoryPaths, "/pricing", ...seoPublicPaths, ...templates.map((template) => `/templates/${template.slug}`)]
    .map((path) => ({ url: new URL(path, siteOrigin).href }));
}
