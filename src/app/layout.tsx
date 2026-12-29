import type { Metadata } from "next";
import { Be_Vietnam_Pro, Cormorant_Garamond, Dancing_Script, Playfair_Display } from "next/font/google";
import "./globals.css";
import "./invitation-fonts.css";
import "./storefront.css";
import "./preview.css";
import "./wedding-animation.css";
import "./editor-workspace.css";
import "@/components/reunion/reunion.css";
import "@/components/reunion/reunion-editor.css";
import { TemplatePreviewProvider } from "@/components/templates/TemplatePreviewProvider";
import { ApplicationLocaleProvider, T } from "@/components/i18n/LocaleProvider";
import { siteDescription, siteOrigin, siteTitle, socialImage, socialImageUrl } from "@/lib/site-metadata";

const sans = Be_Vietnam_Pro({ variable: "--font-body", subsets: ["latin", "vietnamese"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const serif = Playfair_Display({ variable: "--font-editorial", subsets: ["latin", "vietnamese"], weight: ["400", "500", "600"], display: "swap", preload: false });
const marketingSerif = Cormorant_Garamond({ variable: "--font-marketing-editorial", subsets: ["latin", "vietnamese"], weight: ["400", "500"], style: ["normal", "italic"], display: "swap", preload: false });
const handwritten = Dancing_Script({ variable: "--font-handwritten", subsets: ["latin", "vietnamese"], weight: ["400", "600"], display: "swap", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: { default: siteTitle, template: "%s | Cardora" },
  description: siteDescription,
  applicationName: "Cardora",
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: "/favicon.ico?v=3", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/brand/cardora-icon-v3-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/cardora-icon-v3-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon.png?v=3", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=3", sizes: "180x180", type: "image/png" }],
  },
  openGraph: { type: "website", locale: "vi_VN", alternateLocale: ["en_US"], siteName: "Cardora", title: siteTitle, description: siteDescription,
    images: [socialImage] },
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
