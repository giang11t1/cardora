"use client";

import { isValidWeddingSlug } from "@/lib/wedding-slug";
import { publicSiteOrigin } from "@/lib/site-metadata";

export function publishedInvitationUrl(slug: string, path: string, origin: string): string | null {
  if (!isValidWeddingSlug(slug) || path !== `/w/${slug}`) return null;
  try {
    const base = new URL(origin);
    if (!["http:", "https:"].includes(base.protocol) || base.origin !== origin) return null;
    const url = new URL(path, publicSiteOrigin(origin));
    return url.pathname === path && !url.search && !url.hash ? url.href : null;
  } catch {
    return null;
  }
}

export async function sharePublishedInvitation(url: string): Promise<"shared" | "copied"> {
  if (typeof navigator.share === "function") {
    await navigator.share({ title: "Thiệp cưới", url });
    return "shared";
  }
  await navigator.clipboard.writeText(url);
  return "copied";
}
