import { z } from "zod";
import { imageSourceSchema, plainText } from "./wedding-modules.ts";
import type { WeddingTemplateSlug } from "./catalog";

export const giftStyles = ["traditional", "letter", "pastel", "cinematic", "car", "editorial", "botanical", "heart", "luxury"] as const;
export const giftStyleLabels: Record<typeof giftStyles[number], string> = {
  traditional: "Đỏ vàng song hỷ", letter: "Phong thư sáp hồng", pastel: "Hộp quà hồng", cinematic: "Hộp phim",
  car: "Xe cưới chở quà", editorial: "Đen trắng tạp chí", botanical: "Giỏ hoa", heart: "Hộp trái tim", luxury: "Champagne ánh vàng",
};
export const templateGiftStyles: Record<WeddingTemplateSlug, typeof giftStyles[number]> = {
  "the-dear-my-love": "heart",
  "moonlit-garden": "botanical",
  "hy-su": "traditional", "love-letter": "letter", "dear-love": "pastel", "our-film": "cinematic",
  "just-married": "car", "the-vow": "editorial", "secret-garden": "botanical", amour: "heart", "the-eternity": "luxury",
};
export const giftRecipientSchema = z.object({
  enabled: z.boolean().default(false), name: plainText(120).default(""),
  avatar: imageSourceSchema.nullable().default(null), bankName: plainText(120).default(""),
  accountHolder: plainText(150).default(""), accountNumber: plainText(80).default(""),
  qrImage: imageSourceSchema.nullable().default(null),
});
export type GiftRecipient = z.infer<typeof giftRecipientSchema>;
export const giftRecipientsSchema = z.object({ bride: giftRecipientSchema, groom: giftRecipientSchema });
export const giftSettingsSchema = z.object({
  enabled: z.boolean().default(true), heading: plainText(150).default("Gửi chút yêu thương"),
  description: plainText(1000).default("Sự hiện diện của bạn là món quà quý giá nhất."),
  customText: z.object({ heading: z.boolean().optional(), description: z.boolean().optional() }).optional(),
  style: z.enum(giftStyles), animation: z.boolean().default(true), recipients: giftRecipientsSchema,
});
export type GiftSettings = z.infer<typeof giftSettingsSchema>;
export function configuredRecipient(recipient: GiftRecipient): boolean {
  return recipient.enabled && !!recipient.name && !!recipient.qrImage &&
    !!recipient.bankName && !!recipient.accountHolder && !!recipient.accountNumber;
}
export function visibleGiftRecipients(settings: GiftSettings, demo: boolean) {
  return (["bride", "groom"] as const).filter((side) =>
    settings.recipients[side].enabled && (demo || configuredRecipient(settings.recipients[side])));
}
