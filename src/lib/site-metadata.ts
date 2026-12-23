const configuredOrigin = process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://cardora-brown.vercel.app";
const site = new URL(configuredOrigin);
if (!["https:", "http:"].includes(site.protocol) || site.username || site.password) {
  throw new Error("APP_BASE_URL or NEXT_PUBLIC_SITE_URL must be an HTTP(S) URL without credentials.");
}

export const siteOrigin = site.origin;
export const socialImageUrl = new URL("/brand/cardora-social-v2.png", siteOrigin).href;
export const siteTitle = "Cardora – Thiệp mời online | Online invitations";
export const siteDescription = "Tạo thiệp mời online mang dấu ấn riêng. Create a beautiful, personal invitation with Cardora.";
