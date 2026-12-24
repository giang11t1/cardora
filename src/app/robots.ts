import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: process.env.VERCEL_ENV === "preview" ? { userAgent: "*", disallow: "/" }
      : { userAgent: "*", allow: "/", disallow: ["/api/", "/editor/", "/admin", "/partner", "/thiep-cua-toi", "/tai-khoan", "/lich-su-thanh-toan"] },
    sitemap: new URL("/sitemap.xml", siteOrigin).href,
  };
}
