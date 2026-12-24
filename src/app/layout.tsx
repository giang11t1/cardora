import type { Metadata } from "next";
import { Be_Vietnam_Pro, Cormorant_Garamond, Dancing_Script, Playfair_Display } from "next/font/google";
import "./globals.css";
import "./invitation-fonts.css";
import "./storefront.css";
import "./preview.css";
import "./wedding-animation.css";
import "./editor-workspace.css";
import { TemplatePreviewProvider } from "@/components/templates/TemplatePreviewProvider";
import { ApplicationLocaleProvider, T } from "@/components/i18n/LocaleProvider";
import { siteDescription, siteOrigin, siteTitle, socialImageUrl } from "@/lib/site-metadata";

const sans = Be_Vietnam_Pro({ variable: "--font-body", subsets: ["latin", "vietnamese"], weight: ["400", "500", "600", "700"], display: "swap" });
const serif = Playfair_Display({ variable: "--font-editorial", subsets: ["latin", "vietnamese"], weight: ["400", "500", "600"], display: "swap" });
const marketingSerif = Cormorant_Garamond({ variable: "--font-marketing-editorial", subsets: ["latin", "vietnamese"], weight: ["400", "500"], style: ["normal", "italic"], display: "swap" });
const handwritten = Dancing_Script({ variable: "--font-handwritten", subsets: ["latin", "vietnamese"], weight: ["400", "600"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: { default: siteTitle, template: "%s | Cardora" },
  description: siteDescription,
  applicationName: "Cardora",
  icons: {
    icon: [
      { url: "/favicon.ico?v=2", sizes: "any" },
      { url: "/brand/cardora-icon-v2-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/cardora-icon-v2-192.png", sizes: "192x192", type: "image/png" },
      { url: "/brand/cardora-icon-v2-512.png", sizes: "512x512", type: "image/png" },
      { url: "/brand/cardora-icon-v2.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: [{ url: "/brand/cardora-apple-v2.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: { type: "website", locale: "vi_VN", alternateLocale: ["en_US"], siteName: "Cardora", title: siteTitle, description: siteDescription,
    images: [{ url: socialImageUrl, width: 1200, height: 630, alt: "Cardora — Mỗi tấm thiệp, một câu chuyện. Every invitation tells a story." }] },
  twitter: { card: "summary_large_image", title: siteTitle, description: siteDescription, images: [socialImageUrl] },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`${sans.variable} ${serif.variable} ${marketingSerif.variable} ${handwritten.variable} antialiased`}
    >
      <body><ApplicationLocaleProvider><a className="skip-link" href="#main-content"><T text="Đến nội dung chính" /></a><TemplatePreviewProvider>{children}</TemplatePreviewProvider></ApplicationLocaleProvider></body>
    </html>
  );
}
