import { getTemplate, type TemplateInfo, type TemplateSlug } from "./catalog.ts";

export interface ThemeTokens {
  background: string; surface: string; primary: string; secondary: string; accent: string;
  text: string; mutedText: string; border: string; heading: string;
  buttonBackground: string; buttonText: string; calendarAccent: string;
  wishBubbleBackground: string; wishBubbleText: string;
}
export interface ThemeVariant { id: string; name: string; swatch: string; tokens: ThemeTokens }

// Each row follows the existing swatches; the first preserves the original design.
const palettes: Record<TemplateSlug, [string, string, string, string, string][]> = {
  "the-reunion": [["original", "Trang vở cũ", "#faf6e9", "#294b3d", "#413d32"], ["school", "Sân trường", "#f3f5ec", "#47604a", "#293c2e"]],
  "the-dear-my-love": [["original", "Hồng thư tình", "#fff7f5", "#a52d46", "#63323d"], ["blush", "Hồng phấn", "#fff7f5", "#a05265", "#63323d"]],
  "moonlit-garden": [["original", "Ánh trăng", "#f7f5ef", "#38463d", "#202a35"], ["mist", "Sương đêm", "#e9e2d5", "#52655a", "#273d36"]],
  "hy-su": [["original", "Son truyền thống", "#fff7e8", "#85252d", "#702329"], ["champagne", "Vàng champagne", "#fbf3e3", "#725220", "#44341e"], ["ivory", "Lụa ngà", "#f6e9d2", "#785444", "#48332a"]],
  "the-eternity": [["original", "Golden Eternity", "#faf6ef", "#77613e", "#423b31"], ["pearl", "Pearl Ivory", "#f3ece0", "#695344", "#3d3029"], ["mocha", "Nâu mocha (đã lưu)", "#eee7df", "#5e5449", "#352e29"], ["midnight", "Midnight Romance", "#202334", "#d4bd86", "#f4ead8"], ["emerald", "Emerald Luxury", "#18362e", "#d0b77d", "#f4ead8"]],
  "dear-love": [["original", "Xanh ô liu", "#f8f5ef", "#525b43", "#302c28"], ["linen", "Vải lanh", "#e5e3d9", "#5f6149", "#34352c"], ["rosewood", "Gỗ hồng", "#f5eeea", "#79564e", "#44312c"]],
  "love-letter": [["original", "Hồng thư tay", "#fff4ec", "#834551", "#50333a"], ["parchment", "Giấy ngà", "#fff4ec", "#785b35", "#473724"]],
  "our-film": [["original", "Phim đêm", "#222622", "#d0b886", "#f4ead8"], ["sepia", "Phim hoài niệm", "#e5d7bd", "#675332", "#352d22"]],
  "just-married": [["original", "Xanh hành trình", "#fff8e8", "#4c6658", "#364c40"], ["vanilla", "Kem vani", "#fff8e8", "#796037", "#453721"], ["terracotta", "Đất nung", "#fbefe8", "#95513c", "#542f25"]],
  "the-vow": [["original", "Đỏ rượu", "#f8efe9", "#702d38", "#4c2b2b"], ["oyster", "Trắng vỏ sò", "#faf7f0", "#726454", "#3d352c"]],
  "secret-garden": [["original", "Vườn xanh", "#edf3e6", "#43664c", "#2c4935"], ["sage", "Lá xô thơm", "#edf3e6", "#596b48", "#34412b"], ["blossom", "Hoa hồng đất", "#f6e9e1", "#825b4a", "#49352c"]],
  amour: [["original", "Hồng tình yêu", "#fff0f2", "#8f344b", "#64313e"], ["blush", "Hồng phấn", "#fff0f2", "#915863", "#54343c"]],
};

export function contrastRatio(first: string, second: string) {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
  };
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function mix(first: string, second: string, amount: number) {
  return `#${[1, 3, 5].map((index) => Math.round(
    Number.parseInt(first.slice(index, index + 2), 16) * (1 - amount)
      + Number.parseInt(second.slice(index, index + 2), 16) * amount,
  ).toString(16).padStart(2, "0")).join("")}`;
}
export function themeVariants(template: TemplateInfo): ThemeVariant[] {
  return palettes[template.slug].map(([id, name, background, primary, text], index) => {
    const surface = mix(background, text === "#f4ead8" ? "#000000" : "#ffffff", 0.45);
    const buttonText = contrastRatio(primary, "#ffffff") >= 4.5 ? "#ffffff" : "#161616";
    return { id, name, swatch: template.colors[index], tokens: {
      background, surface, primary,
      secondary: template.slug === "moonlit-garden" && id === "original" ? "#dddcd2" : mix(background, primary, 0.09),
      accent: template.slug === "moonlit-garden" && id === "original" ? "#a4ad9d" : primary,
      text, mutedText: mix(text, background, 0.16), border: mix(background, text, 0.25),
      heading: text, buttonBackground: primary, buttonText, calendarAccent: primary,
      wishBubbleBackground: surface, wishBubbleText: text,
    } };
  });
}
export function resolveThemeVariant(slug: TemplateSlug, id?: string | null) {
  const variants = themeVariants(getTemplate(slug)!);
  return variants.find((variant) => variant.id === id) ?? variants[0];
}
export function themeHref(path: string, variant?: string | null) {
  if (!variant || variant === "original") return path;
  const url = new URL(path, "https://cardora.invalid");
  url.searchParams.set("theme", variant);
  return `${url.pathname}${url.search}${url.hash}`;
}
export function themeVariables(tokens: ThemeTokens) {
  return {
    "--wedding-background": tokens.background, "--wedding-text": tokens.text,
    "--wedding-accent": tokens.accent, "--wedding-accent-text": tokens.heading,
    "--wedding-button-text": tokens.buttonText,
    ...Object.fromEntries(Object.entries(tokens).map(([key, value]) => [`--invitation-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, value])),
  };
}
