import { publishingPackages } from "../config/publishing-packages.ts";
import { templatePlanMetadata } from "../config/payment-entitlement-metadata.ts";

export type TemplateCategory = "Truyền thống" | "Sang trọng" | "Tối giản" | "Họp lớp";
export type WeddingTemplateSlug = "hy-su" | "the-eternity" | "dear-love" | "love-letter" | "our-film" | "just-married" | "the-vow" | "secret-garden" | "amour" | "moonlit-garden" | "the-dear-my-love";
export type TemplateSlug = WeddingTemplateSlug | "the-reunion";

// Development discovery is database-independent; production keeps the local verification gate.
export const reunionEnabled = process.env.NODE_ENV === "development"
  || (process.env.NEXT_PUBLIC_CARDORA_REUNION === "local"
    && process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:55321");

export interface TemplateInfo {
  slug: TemplateSlug;
  name: string;
  category: TemplateCategory;
  description: string;
  image: string;
  price: number;
  badge?: string;
  colors: string[];
  theme: { accent: string; background: string; text: string };
}

export function getTemplatePackage(slug: TemplateSlug) {
  const minimumPlan = templatePlanMetadata[slug]?.minimumPlan;
  const plan = publishingPackages.find(
    (item) => item.id === minimumPlan
  );

  if (!plan) {
    throw new Error(`Missing plan configuration for template: ${slug}`);
  }

  return plan;
}

export const templates: TemplateInfo[] = [
  { slug: "hy-su", name: "Hỷ Sự", category: "Truyền thống", description: "Nét son truyền thống, gửi trọn lời hỷ. Dành cho ngày vui đậm bản sắc Việt.", image: "/images/flowers.jpg", price: getTemplatePackage("hy-su").price, colors: ["#8c252b", "#c7a35f", "#f6e9d2"], theme: { accent: "#85252d", background: "#fff7e8", text: "#702329" } },
  { slug: "the-eternity", name: "The Eternity", category: "Sang trọng", description: "Một bản tình ca vượt thời gian. Tinh tế trong từng khoảng trắng và nét chữ.", image: "/images/wedding-hero.jpg", price: getTemplatePackage("the-eternity").price, badge: "Được yêu thích", colors: ["#b29a70", "#f3ece0", "#5e5449", "#202334", "#18362e"], theme: { accent: "#77613e", background: "#faf6ef", text: "#423b31" } },
  { slug: "dear-love", name: "Dear Love", category: "Tối giản", description: "Nhẹ nhàng như một lá thư tay. Lưu lại những điều giản dị mà thật đẹp.", image: "/images/couple.jpg", price: getTemplatePackage("dear-love").price, badge: "Mẫu mới", colors: ["#a4a68c", "#e5e3d9", "#c7b8ad"], theme: { accent: "#525b43", background: "#f8f5ef", text: "#302c28" } },
  { slug: "love-letter", name: "Love Letter", category: "Sang trọng", description: "Lá thư viết tay và cánh hồng, gửi một lời hẹn thật dịu dàng.", image: "/images/table.jpg", price: getTemplatePackage("love-letter").price, colors: ["#8b4b55", "#fff4ec"], theme: { accent: "#834551", background: "#fff4ec", text: "#50333a" } },
  { slug: "our-film", name: "Our Film", category: "Tối giản", description: "Thước phim của hai chúng mình, với từng khung hình đáng nhớ.", image: "/images/wedding-hero.jpg", price: getTemplatePackage("our-film").price, colors: ["#242925", "#e5d7bd"], theme: { accent: "#d0b886", background: "#222622", text: "#f4ead8" } },
  { slug: "just-married", name: "Just Married", category: "Tối giản", description: "Chuyến xe hạnh phúc đi qua hai mái nhà, cùng đến một ngày vui.", image: "/images/celebration.jpg", price: getTemplatePackage("just-married").price, colors: ["#5b7467", "#fff8e8", "#bd7258"], theme: { accent: "#4c6658", background: "#fff8e8", text: "#364c40" } },
  { slug: "the-vow", name: "The Vow", category: "Sang trọng", description: "Lời hẹn lãng mạn qua những trang tạp chí cưới, sang trọng như một bộ thiệp thiết kế riêng.", image: "/images/couple.jpg", price: getTemplatePackage("the-vow").price, colors: ["#702d38", "#f8efe9"], theme: { accent: "#702d38", background: "#f8efe9", text: "#4c2b2b" } },
  { slug: "secret-garden", name: "Secret Garden", category: "Sang trọng", description: "Khu vườn riêng của hai người, nơi hoa nở cùng lời hẹn.", image: "/images/flowers.jpg", price: getTemplatePackage("secret-garden").price, colors: ["#43664c", "#edf3e6", "#d9b4a0"], theme: { accent: "#43664c", background: "#edf3e6", text: "#2c4935" } },
  { slug: "amour", name: "Amour", category: "Sang trọng", description: "Nét mực hồng, dải lụa mềm và một tình yêu được viết thành lời.", image: "/images/ceremony.jpg", price: getTemplatePackage("amour").price, colors: ["#8f344b", "#fff0f2"], theme: { accent: "#8f344b", background: "#fff0f2", text: "#64313e" } },
  { slug: "moonlit-garden", name: "Moonlit Garden", category: "Sang trọng", description: "Một khu vườn dưới ánh trăng, nơi câu chuyện của hai người bắt đầu.", image: "/images/moonlit-editorial/couple.webp", price: getTemplatePackage("moonlit-garden").price, colors: ["#38463d", "#a4ad9d"], theme: { accent: "#38463d", background: "#f7f5ef", text: "#202a35" } },
  { slug: "the-dear-my-love", name: "The Dear My Love", category: "Sang trọng", description: "Một lá thư hồng, những tấm ảnh kỷ niệm và lời hẹn yêu thương.", image: "/images/dear-my-love/embrace.webp", price: getTemplatePackage("the-dear-my-love").price, badge: "Mẫu mới", colors: ["#A52D46", "#DCA0AD"], theme: { accent: "#A52D46", background: "#FFF7F5", text: "#63323D" } },
  ...(reunionEnabled ? [{
    slug: "the-reunion" as const, name: "The Reunion", category: "Họp lớp" as const,
    description: "Trang vở thanh xuân, hẹn ngày trở về bên thầy cô và bạn cũ.",
    image: "/images/reunion/courtyard.webp", price: getTemplatePackage("the-reunion").price, badge: "Basic",
    colors: ["#294b3d", "#47604a"], theme: { accent: "#294b3d", background: "#faf6e9", text: "#413d32" },
  }] : []),
];

const planDescriptions = {
  basic: "Một lời mời đẹp, một ngày đáng nhớ.",
  premium: "Mọi điều cần cho ngày chung đôi.",
  luxury: "Câu chuyện của bạn, theo cách của bạn.",
} as const;

export const plans = publishingPackages.map((plan) => ({
  id: plan.id,
  name: plan.name,
  price: plan.price,
  description: planDescriptions[plan.id],
  features: [
    ...plan.features,
    `Album tối đa ${plan.photoLimit} ảnh`,
    `Website trong ${plan.validity}`,
  ],
  popular: plan.id === "premium",
}));

export function currency(value: number, locale: "vi" | "en" = "vi") {
  return locale === "en" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value) : new Intl.NumberFormat("vi-VN").format(value) + "đ";
}

export function getTemplate(slug: string) {
  return templates.find((template) => template.slug === slug);
}
