import type { MetadataRoute } from "next";
import { templates } from "@/lib/catalog";
import { siteOrigin } from "@/lib/site-metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/templates", "/pricing", ...templates.map((template) => `/templates/${template.slug}`)]
    .map((path) => ({ url: new URL(path, siteOrigin).href }));
}
