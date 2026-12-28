import { z } from "zod";
import { imageSourceSchema, type GalleryImage } from "./wedding-modules";
import type { WeddingData } from "./wedding";
import type { ResolvedWeddingDocument } from "./wedding-document";
import type { Artwork } from "./atelier";
import { visibleGiftRecipients } from "./wedding-gifts";
import { defaultHeroImage } from "./hero-background";
import { moonlitAtmosphereImage } from "./moonlit-images";

export const invitationImageOverridesSchema = z.record(z.string().min(1).max(100), imageSourceSchema);
export const invitationImageKey = (id: string) => `hy:invitation-images:${id}:v1`;
export type InvitationImage = GalleryImage & { section: string; defaultSrc: string };

export function invitationImages(data: WeddingData, document: ResolvedWeddingDocument, overrides: Record<string, string>, cover: Artwork | null, templateSlug: string): InvitationImage[] {
  const photo = (id: string, section: string, alt: string, src: string): InvitationImage => ({
    id, section, alt, defaultSrc: src, src: overrides[id] ?? src,
    crop: "cover", aspectRatio: 0.75, focalX: 50, focalY: 50, caption: "",
  });
  return [
    photo("hero-background", "Trang bìa", "Ảnh nền trang bìa", defaultHeroImage),
    ...document.galleryImages.map((image) => ({ ...image, id: `gallery:${image.id}`, section: "Album ảnh", defaultSrc: data.gallery[Number(image.id.match(/^photo-(\d+)$/)?.[1])]?.src ?? image.src })),
    ...(cover ? [photo("cover", "Trang mở đầu", "Ảnh trang bìa", cover.photo)] : []),
    ...(!cover || ["the-eternity", "the-vow", "moonlit-garden", "the-dear-my-love"].includes(templateSlug)
      ? [photo("hero", "Trang mở đầu", "Ảnh trang mở đầu", data.couple.heroImage)] : []),
    ...(["the-eternity", "the-vow", "moonlit-garden", "the-dear-my-love"].includes(templateSlug)
      ? [photo("closing-background", "Lời cảm ơn", "Ảnh nền", overrides.hero ?? data.couple.heroImage)] : []),
    photo("groom", "Hai chúng mình", "Chân dung chú rể", data.couple.groom.photo),
    photo("bride", "Hai chúng mình", "Chân dung cô dâu", data.couple.bride.photo),
    ...data.loveStory.map((item, index) => photo(`story-${index}`, "Chuyện chúng mình", item.title, item.image)),
    ...(templateSlug === "moonlit-garden" ? [photo("moonlit-atmosphere", "Ảnh trang trí", "Không gian tiệc cưới", moonlitAtmosphereImage)] : []),
    ...document.weddingEvents.filter((event) => event.visible && event.image && document.venueSettings.photos).map((event) => {
      const id = `venue:${event.id}`;
      return { ...photo(id, "Địa điểm", `Địa điểm ${event.venue}`, event.image!), src: event.image!, defaultSrc: overrides[`default:${id}`] ?? event.image! };
    }),
    ...(document.giftSettings.enabled ? visibleGiftRecipients(document.giftSettings, data.gift.demo) : []).flatMap((side) => {
      const recipient = document.giftSettings.recipients[side];
      return [
        ...(recipient.avatar ? [{ ...photo(`gift:${side}:avatar`, "Quà mừng cưới", `Ảnh ${recipient.name}`, recipient.avatar), src: recipient.avatar, defaultSrc: overrides[`default:gift:${side}:avatar`] ?? recipient.avatar }] : []),
        ...(recipient.qrImage ? [{ ...photo(`gift:${side}:qr`, "Quà mừng cưới", `Mã QR ${recipient.name}`, recipient.qrImage), src: recipient.qrImage, defaultSrc: overrides[`default:gift:${side}:qr`] ?? recipient.qrImage, crop: "contain" as const }] : []),
      ];
    }),
  ];
}
