import type { ComponentType } from "react";
import { HySuTemplate, EternityTemplate, DearLoveTemplate, type WeddingTemplateProps } from "@/components/wedding/templates";
import type { WeddingTemplateSlug } from "./catalog";
import { LoveLetterTemplate, OurFilmTemplate, JustMarriedTemplate, TheVowTemplate, SecretGardenTemplate, AmourTemplate } from "@/components/wedding/collection-templates";
import { MoonlitGardenTemplate } from "@/components/wedding/moonlit-garden";
import { DearMyLoveTemplate } from "@/components/wedding/dear-my-love";

export const templateRegistry: Record<WeddingTemplateSlug, ComponentType<WeddingTemplateProps>> & { "the-reunion"?: never } = {
  "the-dear-my-love": DearMyLoveTemplate,
  "moonlit-garden": MoonlitGardenTemplate,
  "hy-su": HySuTemplate,
  "the-eternity": EternityTemplate,
  "dear-love": DearLoveTemplate,
  "love-letter": LoveLetterTemplate,
  "our-film": OurFilmTemplate,
  "just-married": JustMarriedTemplate,
  "the-vow": TheVowTemplate,
  "secret-garden": SecretGardenTemplate,
  amour: AmourTemplate,
};
