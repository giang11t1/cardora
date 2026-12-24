import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/editor/", "/admin/", "/partner/", "/thiep-cua-toi", "/tai-khoan"] },
    sitemap: new URL("/sitemap.xml", siteOrigin).href,
  };
}
