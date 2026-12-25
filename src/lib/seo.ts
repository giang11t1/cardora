import type { Metadata } from "next";
import { siteOrigin, socialImage, socialImageUrl } from "@/lib/site-metadata";

export const publicRobots: Metadata["robots"] = process.env.VERCEL_ENV === "preview"
  ? { index: false, follow: false } : { index: true, follow: true };

export function pageMetadata(path: string, title: string, description: string, image = socialImageUrl): Metadata {
  const url = new URL(path, siteOrigin).href;
  return {
    title, description, alternates: { canonical: url }, robots: publicRobots,
    openGraph: { type: "website", locale: "vi_VN", siteName: "Cardora", url, title, description,
      images: [image === socialImageUrl ? socialImage : { url: new URL(image, siteOrigin).href, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [new URL(image, siteOrigin).href] },
  };
}
