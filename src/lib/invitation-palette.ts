import { getTemplate, type TemplateSlug } from "./catalog.ts";
import { contrastRatio, resolveThemeVariant } from "./template-themes.ts";

function mix(first: string, second: string, amount: number) {
  return `#${[1, 3, 5].map((index) => Math.round(
    parseInt(first.slice(index, index + 2), 16) * (1 - amount) + parseInt(second.slice(index, index + 2), 16) * amount,
  ).toString(16).padStart(2, "0")).join("")}`;
}

export function invitationPalette(primary: string) {
  const background = mix(primary, "#ffffff", 0.96);
  const secondary = mix(primary, "#ffffff", 0.91);
  let dark = primary;
  for (let amount = 0; contrastRatio(dark, secondary) < 4.5 && amount <= 1; amount += 0.05) {
    dark = mix(primary, "#000000", amount);
  }

  const text = mix(dark, "#000000", 0.45);
  const buttonText = contrastRatio(primary, "#ffffff") >= contrastRatio(primary, "#161616") ? "#ffffff" : "#161616";
  return {
    primary, dark, light: mix(primary, "#ffffff", 0.7),
    background, secondary, surface: mix(primary, "#ffffff", 0.98),
    heading: dark, text, mutedText: dark, border: mix(primary, "#ffffff", 0.6),
    accent: primary, decorative: dark, buttonBackground: primary, buttonText,
    calendarAccent: dark, wishBubbleBackground: secondary, wishBubbleText: text,
  };
}

export function resolveInvitationTheme(slug: TemplateSlug, saved: { accent: string; background: string; text: string }, variant?: string) {
  const template = getTemplate(slug)!;
  const selected = resolveThemeVariant(slug, variant);
  const custom = saved.accent.toLowerCase() !== template.theme.accent.toLowerCase();
  const palette = custom ? invitationPalette(saved.accent) : null;
  const base = palette ?? selected.tokens;
  const background = saved.background !== template.theme.background ? saved.background : base.background;
  const text = saved.text !== template.theme.text ? saved.text : base.text;
  const decorative = palette?.decorative
    ?? (slug === "hy-su" && selected.id === "original" ? template.colors[1] : selected.tokens.heading);
  const coverBackground = mix(base.primary, "#000000", 0.6);
  const coverText = "#fff7e8";
  const coverDecorative = contrastRatio(decorative, coverBackground) >= 4.5 ? decorative : coverText;
  return {
    custom, variant: selected.id, name: custom ? "Màu tùy chỉnh" : selected.name,
    tokens: {
      ...base, background, text,
      heading: saved.text !== template.theme.text ? saved.text : base.heading,
      dark: palette?.dark ?? selected.tokens.heading,
      light: palette?.light ?? selected.tokens.secondary,
      decorative, coverBackground, coverText, coverDecorative,
    },
  };
}
