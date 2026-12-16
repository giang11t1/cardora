import { test } from "node:test";
import assert from "node:assert/strict";
import { invitationPalette, resolveInvitationTheme } from "../src/lib/invitation-palette.ts";
import { contrastRatio, themeVariants } from "../src/lib/template-themes.ts";
import { templates } from "../src/lib/catalog.ts";
import { heroBackgroundDefaults, heroBackgroundSchema } from "../src/lib/hero-background.ts";

test("custom invitation palettes retain the selected color and readable text", () => {
  for (const color of ["#b21f32", "#68753b", "#142e57", "#f7b8cc", "#a890cb", "#20ef32", "#ffffff", "#000000"]) {
    const palette = invitationPalette(color);
    assert.equal(palette.primary, color);
    assert.ok(contrastRatio(palette.heading, palette.background) >= 4.5, color);
    assert.ok(contrastRatio(palette.heading, palette.secondary) >= 4.5, color);
    assert.ok(contrastRatio(palette.text, palette.surface) >= 4.5, color);
    assert.ok(contrastRatio(palette.buttonText, palette.buttonBackground) >= 4.5, color);
  }
});

test("preset and custom colors share one resolver without reclassifying presets", () => {
  for (const template of templates) {
    for (const variant of themeVariants(template)) {
      const resolved = resolveInvitationTheme(template.slug, template.theme, variant.id);
      assert.equal(resolved.custom, false);
      assert.equal(resolved.name, variant.name);
      for (const [key, value] of Object.entries(variant.tokens)) assert.equal(resolved.tokens[key], value, `${template.slug}/${key}`);
    }
    for (const accent of ["#68753b", "#142e57", "#f7b8cc", "#a890cb"]) {
      const resolved = resolveInvitationTheme(template.slug, { ...template.theme, accent }, themeVariants(template)[1].id);
      assert.equal(resolved.custom, true);
      assert.equal(resolved.name, "Màu tùy chỉnh");
      assert.equal(resolved.tokens.primary, accent);
      assert.ok(contrastRatio(resolved.tokens.coverText, resolved.tokens.coverBackground) >= 4.5);
      assert.ok(contrastRatio(resolved.tokens.coverDecorative, resolved.tokens.coverBackground) >= 4.5);
    }
    assert.equal(resolveInvitationTheme(template.slug, template.theme, "original").custom, false);
  }
});

test("subtle background defaults do not replace saved user overlays or positioning", () => {
  assert.equal(heroBackgroundDefaults("hy-su").overlayOpacity, 0.15);
  const saved = heroBackgroundSchema.parse({ overlayOpacity: 0.65, overlayColor: "#123456", brightness: 0.8, blur: 2, positionX: 70, zoom: 1.2 });
  assert.equal(saved.overlayOpacity, 0.65);
  assert.equal(saved.overlayColor, "#123456");
  assert.equal(saved.brightness, 0.8);
  assert.equal(saved.blur, 2);
  assert.equal(saved.positionX, 70);
  assert.equal(saved.zoom, 1.2);
  assert.equal(heroBackgroundDefaults("our-film").overlayOpacity, 0.55);
});
