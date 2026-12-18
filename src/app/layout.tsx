import type { Metadata } from "next";
import { Be_Vietnam_Pro, Cormorant_Garamond, Dancing_Script, Playfair_Display } from "next/font/google";
import "./globals.css";
import "./storefront.css";
import "./preview.css";
import "./wedding-animation.css";
import "./editor-workspace.css";
import { TemplatePreviewProvider } from "@/components/templates/TemplatePreviewProvider";
import { ApplicationLocaleProvider, T } from "@/components/i18n/LocaleProvider";

const sans = Be_Vietnam_Pro({ variable: "--font-body", subsets: ["latin", "vietnamese"], weight: ["400", "500", "600", "700"], display: "swap" });
const serif = Playfair_Display({ variable: "--font-editorial", subsets: ["latin", "vietnamese"], weight: ["400", "500", "600"], display: "swap" });
const marketingSerif = Cormorant_Garamond({ variable: "--font-marketing-editorial", subsets: ["latin", "vietnamese"], weight: ["400", "500"], style: ["normal", "italic"], display: "swap" });
const handwritten = Dancing_Script({ variable: "--font-handwritten", subsets: ["latin", "vietnamese"], weight: ["400", "600"], display: "swap" });

const title = "Cardora – Tạo thiệp mời online đẹp và cá nhân hóa.";
const description = "Tạo thiệp cưới, thiệp sinh nhật, thiệp mời sự kiện online với Cardora. Thiết kế tinh tế, hiệu ứng sống động và mang dấu ấn riêng của bạn.";

export const metadata: Metadata = {
  title: { default: title, template: "%s | Cardora" },
  description,
  applicationName: "Cardora",
  openGraph: { type: "website", locale: "vi_VN", siteName: "Cardora", title, description },
  twitter: { card: "summary", title, description },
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
