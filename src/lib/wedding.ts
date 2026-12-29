import type { TemplateInfo, WeddingTemplateSlug } from "./catalog";
import type { WeddingPresentation } from "./wedding-document";
import type { GiftRecipient } from "./wedding-gifts";

export type WeddingSection = "hero" | "countdown" | "couple" | "story" | "gallery" | "events" | "rsvp" | "guestbook" | "gift" | "closing";

export interface WeddingData {
  presentation?: WeddingPresentation;
  id: string;
  couple: {
    bride: { name: string; fullName: string; introduction: string; photo: string };
    groom: { name: string; fullName: string; introduction: string; photo: string };
    headline: string;
    date: string;
    heroImage: string;
    closingMessage: string;
  };
  events: {
    id: string;
    family: "bride" | "groom" | "both";
    title: string;
    date: string;
    venue: string;
    address: string;
  }[];
  loveStory: { id?: string; date: string; title: string; description: string; image: string }[];
  gallery: { src: string; alt: string }[];
  theme: { accent: string; background: string; text: string };
  music: { enabled: boolean; title: string; source: "original-demo" | string };
  rsvp: { enabled: boolean; maxGuests: number; deadline: string; ceremonySelectionEnabled?: boolean };
  guestbook: { enabled: boolean; entries: { id: string; name: string; message: string }[] };
  gift: { enabled: boolean; message: string; qrPayload: string; demo: boolean; recipients?: { bride: GiftRecipient; groom: GiftRecipient } };
  sections: Record<WeddingSection, boolean>;
}

export const mockWedding: WeddingData = {
  id: "minh-an-thanh-ha",
  couple: {
    bride: { name: "Thanh Hà", fullName: "Nguyễn Thanh Hà", introduction: "Một cô gái yêu những buổi sáng chậm rãi, hoa tươi và những chuyến đi không cần kế hoạch.", photo: "/images/wedding-hero.jpg" },
    groom: { name: "Minh An", fullName: "Trần Minh An", introduction: "Một chàng trai thích nhiếp ảnh, những tách cà phê ngon và được cùng Hà đi qua mọi mùa trong đời.", photo: "/images/couple.jpg" },
    headline: "Có nhau, là có nhà.",
    date: "2027-12-18T17:00:00+07:00",
    heroImage: "/images/couple.jpg",
    closingMessage: "Cảm ơn bạn đã là một phần trong câu chuyện của chúng mình. Hẹn gặp bạn trong ngày thật đặc biệt này.",
  },
  events: [
    { id: "bride", family: "bride", title: "Lễ vu quy", date: "2027-12-18T09:00:00+07:00", venue: "Tư gia nhà gái", address: "18 đường Hoa Mai, quận Phú Nhuận, TP. Hồ Chí Minh" },
    { id: "groom", family: "groom", title: "Lễ thành hôn", date: "2027-12-18T11:00:00+07:00", venue: "Tư gia nhà trai", address: "26 đường Trần Não, phường An Khánh, TP. Hồ Chí Minh" },
    { id: "reception", family: "both", title: "Tiệc chung vui", date: "2027-12-18T17:00:00+07:00", venue: "The Garden House (địa điểm minh họa)", address: "Quận 3, TP. Hồ Chí Minh" },
  ],
  loveStory: [
    { id: "meeting", date: "Tháng 6, 2021", title: "Lần đầu gặp gỡ", description: "Một chiều mưa và một quán cà phê nhỏ. Chúng mình tình cờ ngồi cạnh nhau, rồi quên cả thời gian.", image: "/images/table.jpg" },
    { id: "journey", date: "Tháng 8, 2023", title: "Cùng nhau đi xa", description: "Từ những con phố quen đến những vùng đất mới, mỗi hành trình đều trở nên đẹp hơn khi có nhau.", image: "/images/ceremony.jpg" },
    { id: "proposal", date: "Tháng 2, 2027", title: "Một lời hẹn trọn đời", description: "Không cần lời nói lớn lao. Chỉ một câu hỏi, một cái gật đầu và một hành trình mới bắt đầu.", image: "/images/couple.jpg" },
  ],
  gallery: [
    { src: "/images/couple.jpg", alt: "Ảnh minh họa đôi uyên ương trong ngày cưới" },
    { src: "/images/flowers.jpg", alt: "Không gian lễ cưới trang trí với hoa trắng" },
    { src: "/images/wedding-hero.jpg", alt: "Khoảnh khắc lãng mạn tại lễ cưới" },
    { src: "/images/ceremony.jpg", alt: "Không gian tổ chức lễ cưới ngoài trời" },
    { src: "/images/table.jpg", alt: "Bàn tiệc cưới được trang trí tinh tế" },
    { src: "/images/celebration.jpg", alt: "Không gian chung vui ngày cưới" },
  ],
  theme: { accent: "#49553b", background: "#fbf9f4", text: "#302f29" },
  music: { enabled: true, title: "Một ngày bên nhau — giai điệu demo", source: "original-demo" },
  rsvp: { enabled: true, maxGuests: 5, deadline: "2027-12-10T23:59:00+07:00" },
  guestbook: { enabled: true, entries: [
    { id: "demo-1", name: "Mai Anh", message: "Chúc hai bạn một đời bình an, cùng nhau đi qua thật nhiều mùa yêu!" },
    { id: "demo-2", name: "Hoàng Nam", message: "Thật vui khi được chứng kiến ngày đặc biệt của hai bạn. Hẹn gặp ở lễ cưới nhé!" },
  ] },
  gift: { enabled: true, message: "Sự hiện diện của bạn là món quà quý giá nhất. Mã bên dưới chỉ để minh họa, không nhận chuyển khoản.", qrPayload: "HY-STUDIO-DEMO-NOT-A-PAYMENT", demo: true },
  sections: { hero: true, countdown: true, couple: true, story: true, gallery: true, events: true, rsvp: true, guestbook: true, gift: true, closing: true },
};

export const defaultGroomIntroduction = "Một chàng trai thích nhiếp ảnh, những tách cà phê ngon và cùng người thương đi qua mọi mùa trong đời.";

const templateCouples: Record<WeddingTemplateSlug, { groom: string; bride: string }> = {
  "the-dear-my-love": { groom: "Gia Bảo", bride: "Minh Châu" },
  "hy-su": { groom: "Đức Anh", bride: "Ngọc Mai" },
  "the-eternity": { groom: "Minh Quân", bride: "Thanh Huyền" },
  "dear-love": { groom: "Hoàng Nam", bride: "Khánh Linh" },
  "love-letter": { groom: "Tuấn Kiệt", bride: "Bảo Ngọc" },
  "our-film": { groom: "Gia Huy", bride: "Phương Anh" },
  "just-married": { groom: "Anh Duy", bride: "Thảo Vy" },
  "the-vow": { groom: "Quang Huy", bride: "Thu Trang" },
  "secret-garden": { groom: "Bảo Long", bride: "Mai Phương" },
  amour: { groom: "Nhật Minh", bride: "Tú Anh" },
  "moonlit-garden": { groom: "Thiên Phúc", bride: "Ánh Dương" },
};

export function formatWeddingDate(date: string | WeddingData, options?: Intl.DateTimeFormatOptions, locale: "vi" | "en" = "vi") {
  const instant = typeof date === "string" ? date : date.couple.date;
  const timeZone = typeof date === "string" ? "Asia/Ho_Chi_Minh" : date.presentation?.calendarSettings.timezone ?? "Asia/Ho_Chi_Minh";
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "vi-VN", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", ...options }).format(new Date(instant));
}

export function mapUrl(address: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export function weddingForTemplate(template: TemplateInfo): WeddingData {
  if (template.slug === "the-reunion") throw new Error("The Reunion requires reunion content, not wedding data.");
  const { groom, bride } = templateCouples[template.slug];
  return {
    ...mockWedding,
    couple: {
      ...mockWedding.couple,
      groom: { ...mockWedding.couple.groom, name: groom, fullName: groom, introduction: defaultGroomIntroduction, ...(template.slug === "moonlit-garden" ? { photo: "/images/moonlit-editorial/moonlight.webp" } : template.slug === "the-dear-my-love" ? { photo: "/images/dear-my-love/groom.webp" } : {}) },
      bride: { ...mockWedding.couple.bride, name: bride, fullName: bride, ...(template.slug === "moonlit-garden" ? { photo: "/images/moonlit-editorial/couple.webp" } : template.slug === "the-dear-my-love" ? { photo: "/images/dear-my-love/bride.webp" } : {}) },
      ...(template.slug === "moonlit-garden" ? { heroImage: "/images/moonlit-editorial/couple.webp" } : template.slug === "the-dear-my-love" ? { heroImage: "/images/dear-my-love/embrace.webp" } : {}),
    },
    ...(template.slug === "moonlit-garden" ? {
      loveStory: mockWedding.loveStory.map((moment, index) => ({ ...moment, image: `/images/moonlit-editorial/${["horizon", "silk", "moonlight"][index]}.webp` })),
      gallery: [
        { src: "/images/moonlit-editorial/couple.webp", alt: "Ảnh minh họa đôi uyên ương trong ngày cưới" },
        { src: "/images/moonlit-editorial/silk.webp", alt: "Không gian lễ cưới ngoài trời" },
        { src: "/images/moonlit-editorial/horizon.webp", alt: "Khoảnh khắc lãng mạn tại lễ cưới" },
        { src: "/images/moonlit-editorial/moonlight.webp", alt: "Ảnh minh họa đôi uyên ương trong ngày cưới" },
        { src: "/images/moonlit-editorial/garden-candles.webp", alt: "Bàn tiệc cưới được trang trí tinh tế" },
      ],
    } : template.slug === "the-dear-my-love" ? {
      loveStory: mockWedding.loveStory.map((moment, index) => ({ ...moment, image: `/images/dear-my-love/${["dance", "ribbon", "portrait"][index]}.webp` })),
      gallery: ["embrace", "joy", "portrait", "dance", "ribbon"].map((image) => ({
        src: `/images/dear-my-love/${image}.webp`,
        alt: "Ảnh minh họa đôi uyên ương trong ngày cưới",
      })),
    } : {}),
    theme: template.theme,
  };
}

export function readableAccent(hex: string) {
  const channels = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return { buttonText: luminance > 0.179 ? "#161616" : "#ffffff", text: luminance > 0.15 ? "#424b35" : hex };
}

export function invitationAnchor(data: WeddingData) {
  if (data.sections.events) return "#events";
  if (data.sections.gallery) return "#gallery";
  return "#main-content";
}
