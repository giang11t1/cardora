export const productionOrigin = "https://cardora.vn";
export const legacyOrigin = "https://cardora-brown.vercel.app";

export function configuredSiteOrigin(): string {
  const preview = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}` : undefined;
  const configured = process.env.APP_BASE_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? preview
    ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : productionOrigin);
  const site = new URL(configured);
  if (!["https:", "http:"].includes(site.protocol) || site.username || site.password
    || site.pathname !== "/" || site.search || site.hash) {
    throw new Error("APP_BASE_URL or NEXT_PUBLIC_SITE_URL must be an HTTP(S) origin without credentials, paths, or query parameters.");
  }
  return site.origin === legacyOrigin || site.origin === "https://www.cardora.vn" ? productionOrigin : site.origin;
}

export function publicSiteOrigin(currentOrigin: string): string {
  const current = new URL(currentOrigin);
  if (!["http:", "https:"].includes(current.protocol) || current.origin !== currentOrigin) {
    throw new Error("Invalid browser origin.");
  }
  if ([productionOrigin, legacyOrigin, "https://www.cardora.vn"].includes(current.origin)) return productionOrigin;
  // Keep local and preview browser links on that deployment unless explicitly configured.
  return process.env.NEXT_PUBLIC_SITE_URL ? configuredSiteOrigin() : current.origin;
}

export const siteOrigin = configuredSiteOrigin();
export const socialImageUrl = new URL("/images/social/cardora-homepage-v2.jpg", productionOrigin).href;
export const socialImage = {
  url: socialImageUrl,
  secureUrl: socialImageUrl,
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "Cardora — Thiệp mời online. Mỗi tấm thiệp, một câu chuyện. Các mẫu Hỷ Sự, Moonlit Garden và Dear Love trên điện thoại.",
};
export const siteTitle = "Cardora – Thiệp mời online | Online invitations";
export const siteDescription = "Tạo thiệp mời online mang dấu ấn riêng. Create a beautiful, personal invitation with Cardora.";
