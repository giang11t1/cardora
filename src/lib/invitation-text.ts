import { z } from "zod";
import type { CSSProperties } from "react";
import { animationSchema } from "../config/animation-presets.ts";
import type { WeddingDraft } from "./demo-store";
import type { WeddingData } from "./wedding";
import type { ResolvedWeddingDocument, WeddingPresentation } from "./wedding-document";

export const textFonts = {
  original: { label: "Phông của mẫu", css: "" },
  editorial: { label: "Playfair Display · Serif", css: "var(--font-editorial), serif" },
  body: { label: "Be Vietnam Pro · Sans serif", css: "var(--font-body), sans-serif" },
  handwritten: { label: "Dancing Script · Viết tay", css: "var(--font-handwritten), cursive" },
  calligraphy: { label: "Cormorant Garamond · Thư pháp", css: "var(--font-marketing-editorial), serif" },
} as const;
const color = z.string().regex(/^#[\da-f]{6}$/i);
const length = z.string().regex(/^(?:auto|none|0|-?\d+(?:\.\d+)?(?:px|%|em|rem))$/);
const spacing = z.string().max(100).refine((value) => value.split(/\s+/).length <= 4 && value.split(/\s+/).every((part) => length.safeParse(part).success));
const dimension = z.string().regex(/^(?:auto|0|\d+(?:\.\d+)?(?:px|%|em|rem))$/);
export const textStyleSchema = z.object({
  fontFamily: z.enum(["original", "editorial", "body", "handwritten", "calligraphy"]).optional(),
  fontSize: z.number().min(6).max(200).optional(),
  fontWeight: z.number().int().min(100).max(900).optional(),
  fontStyle: z.enum(["normal", "italic"]).optional(),
  textDecoration: z.enum(["none", "underline", "line-through", "underline line-through"]).optional(),
  textTransform: z.enum(["none", "uppercase", "lowercase", "capitalize"]).optional(),
  textAlign: z.enum(["left", "center", "right", "justify"]).optional(),
  color: color.optional(), backgroundColor: z.union([color, z.literal("transparent")]).optional(),
  opacity: z.number().min(0).max(1).optional(), letterSpacing: z.number().min(-10).max(40).optional(),
  lineHeight: z.number().min(0.5).max(5).optional(),
  width: dimension.optional(), maxWidth: z.union([dimension, z.literal("none")]).optional(),
  horizontalAlign: z.enum(["left", "center", "right"]).optional(),
  padding: spacing.refine((value) => !/(?:auto|none|-)/.test(value)).optional(), margin: spacing.refine((value) => !value.includes("none")).optional(), rotation: z.number().min(-180).max(180).optional(),
  borderWidth: z.number().min(0).max(30).optional(), borderColor: color.optional(),
  borderStyle: z.enum(["none", "solid", "dashed", "dotted", "double"]).optional(),
  borderRadius: z.number().min(0).max(200).optional(),
  shadowColor: color.optional(), shadowX: z.number().min(-50).max(50).optional(),
  shadowY: z.number().min(-50).max(50).optional(), shadowBlur: z.number().min(0).max(100).optional(),
  shadowOpacity: z.number().min(0).max(1).optional(),
});
export const textElementSchema = z.object({
  content: z.string().max(3000).optional(),
  styles: textStyleSchema.optional(),
  animation: animationSchema.optional(),
});
export const textElementsSchema = z.record(z.string().min(1).max(200), textElementSchema);
export const textFieldsSchema = z.record(z.string().min(1).max(200), z.string().max(3000)).refine((fields) => fields["rsvp:deadline"] === undefined || z.string().datetime({ offset: true }).safeParse(fields["rsvp:deadline"]).success);
export type TextStyle = z.infer<typeof textStyleSchema>;
export type TextElement = z.infer<typeof textElementSchema>;
export type TextSelection = { kind: "text"; id: string; binding?: string; content: string; value: string; styles: TextStyle; generated: boolean; fontFamilyCss?: string };
export type CanvasSelection = TextSelection | { kind: "image"; id: string } | null;

export function textCss(styles: TextStyle = {}): CSSProperties {
  const { fontFamily, horizontalAlign, rotation, shadowColor, shadowX, shadowY, shadowBlur, shadowOpacity, lineHeight, letterSpacing, ...plain } = styles;
  const css: CSSProperties = { ...plain, letterSpacing: letterSpacing === undefined ? undefined : `${letterSpacing}px`, lineHeight };
  if (styles.width !== undefined || styles.maxWidth !== undefined) css.display = "inline-block";
  if (fontFamily && fontFamily !== "original") css.fontFamily = textFonts[fontFamily].css;
  if (rotation !== undefined) css.rotate = `${rotation}deg`;
  if (horizontalAlign) {
    css.display = "block";
    css.marginLeft = horizontalAlign === "left" ? 0 : "auto";
    css.marginRight = horizontalAlign === "right" ? 0 : "auto";
  }
  if (shadowColor || shadowX !== undefined || shadowY !== undefined || shadowBlur !== undefined || shadowOpacity !== undefined) {
    const hex = shadowColor ?? "#000000";
    const rgb = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)).join(", ");
    css.textShadow = `${shadowX ?? 0}px ${shadowY ?? 0}px ${shadowBlur ?? 0}px rgba(${rgb}, ${shadowOpacity ?? 0.3})`;
  }
  return css;
}

export function storyTextId(story: WeddingData["loveStory"][number], legacyPosition: number) {
  const id = story.id ?? ["meeting", "journey", "proposal"][legacyPosition];
  if (!id) throw new Error("Mốc chuyện tình mới cần mã định danh ổn định.");
  return id;
}

export function projectTextFields(data: WeddingData, document: WeddingPresentation): WeddingData {
  const fields = document.textFields ?? {};
  return {
    ...data,
    rsvp: { ...data.rsvp, deadline: fields["rsvp:deadline"] ?? data.rsvp.deadline },
    couple: {
      ...data.couple,
      closingMessage: fields.closingMessage ?? data.couple.closingMessage,
      bride: { ...data.couple.bride, introduction: fields["couple:bride:introduction"] ?? data.couple.bride.introduction },
      groom: { ...data.couple.groom, introduction: fields["couple:groom:introduction"] ?? data.couple.groom.introduction },
    },
    loveStory: data.loveStory.map((story, index) => {
      const id = storyTextId(story, index);
      return { ...story, id, date: fields[`story:${id}:date`] ?? story.date, title: fields[`story:${id}:title`] ?? story.title, description: fields[`story:${id}:description`] ?? story.description };
    }),
  };
}

export function bindingValue(binding: string | undefined, draft: WeddingDraft, document: ResolvedWeddingDocument, data: WeddingData) {
  if (!binding) return undefined;
  if (binding === "brideName" || binding === "groomName" || binding === "headline") return draft[binding];
  if (binding === "date") return document.weddingDate;
  if (binding.startsWith("event:")) {
    const id = binding.slice(6, binding.lastIndexOf(":")), field = binding.slice(binding.lastIndexOf(":") + 1);
    const event = document.weddingEvents.find((item) => item.id === id);
    if (event && (field === "title" || field === "venue" || field === "address" || field === "description" || field === "date" || field === "family")) return event[field];
  }
  if (binding.startsWith("gallery:")) return document.galleryImages.find((item) => `gallery:${item.id}:caption` === binding)?.caption;
  if (binding === "gift:heading") return document.giftSettings.heading;
  if (binding === "rsvp:deadline") return data.rsvp.deadline;
  if (binding === "gift:description") return document.giftSettings.description;
  if (binding.startsWith("gift:")) {
    const [, side, field] = binding.split(":");
    if ((side === "bride" || side === "groom") && (field === "name" || field === "bankName" || field === "accountHolder" || field === "accountNumber")) return document.giftSettings.recipients[side][field];
  }
  if (binding.startsWith("story:")) {
    const id = binding.slice(6, binding.lastIndexOf(":")), field = binding.slice(binding.lastIndexOf(":") + 1);
    const story = data.loveStory.find((item, index) => storyTextId(item, index) === id);
    if (story && (field === "title" || field === "description" || field === "date")) return story[field];
  }
  if (binding === "closingMessage") return data.couple.closingMessage;
  if (binding === "couple:bride:introduction") return data.couple.bride.introduction;
  if (binding === "couple:groom:introduction") return data.couple.groom.introduction;
  return undefined;
}

export function editTextBinding(binding: string, value: string, draft: WeddingDraft, document: WeddingPresentation, resolved: ResolvedWeddingDocument): { draft?: WeddingDraft; document?: WeddingPresentation } {
  if (binding === "brideName" || binding === "groomName" || binding === "headline") return { draft: { ...draft, [binding]: value, ...(binding === "headline" ? { customHeadline: true } : {}) } };
  if (binding === "date") return { document: { ...document, weddingDate: value } };
  if (binding.startsWith("event:")) {
    const id = binding.slice(6, binding.lastIndexOf(":")), field = binding.slice(binding.lastIndexOf(":") + 1);
    return { document: { ...document, weddingEvents: resolved.weddingEvents.map((event) => event.id === id ? { ...event, [field]: value, ...((field === "title" || field === "venue") ? { customText: { ...event.customText, [field]: true } } : {}) } : event) } };
  }
  if (binding.startsWith("gallery:")) return { document: { ...document, galleryImages: resolved.galleryImages.map((image) => `gallery:${image.id}:caption` === binding ? { ...image, caption: value } : image) } };
  if (binding === "gift:heading" || binding === "gift:description") {
    const field = binding.slice(5) as "heading" | "description";
    return { document: { ...document, giftSettings: { ...resolved.giftSettings, [field]: value, customText: { ...resolved.giftSettings.customText, [field]: true } } } };
  }
  if (binding.startsWith("gift:")) {
    const [, side, field] = binding.split(":");
    if (side === "bride" || side === "groom") return { document: { ...document, giftSettings: { ...resolved.giftSettings, recipients: { ...resolved.giftSettings.recipients, [side]: { ...resolved.giftSettings.recipients[side], [field]: value } } } } };
  }
  return { document: { ...document, textFields: { ...document.textFields, [binding]: value } } };
}
