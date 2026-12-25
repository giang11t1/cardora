import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";
import { weddingForTemplate } from "../src/lib/wedding";

const families: Record<string, { heading: string; hero: string }> = {
  "hy-su": { heading: "EB Garamond", hero: "EB Garamond" },
  "the-eternity": { heading: "Cormorant Garamond", hero: "Cormorant Garamond" },
  "dear-love": { heading: "Cormorant Garamond", hero: "Cormorant Garamond" },
  "love-letter": { heading: "Allura", hero: "EB Garamond" },
  "our-film": { heading: "Noto Serif Display", hero: "Playfair Display" },
  "just-married": { heading: "Great Vibes", hero: "Great Vibes" },
  "secret-garden": { heading: "Dancing Script", hero: "Lora" },
  "amour": { heading: "Cormorant Garamond", hero: "Dancing Script" },
  "moonlit-garden": { heading: "Cormorant Garamond", hero: "Cormorant Garamond" },
};

for (const template of templates.filter((item) => item.slug !== "the-vow")) {
  for (const width of [375, 390, 430, 768, 1440]) {
    test(`${template.slug} typography at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const wedding = weddingForTemplate(template);
      const draft = { ...createInitialDraft(wedding), visibleSections: Object.keys(wedding.sections), rsvpEnabled: true, brideName: "Nguyễn Thị Thu Trang", groomName: "Trần Quang Huy" };
      await page.goto(`/demo/${template.slug}`);
      await page.evaluate(({ slug, draft }) => localStorage.setItem(`hy:draft:${slug}`, JSON.stringify(draft)), { slug: template.slug, draft });
      await page.reload();
      await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
      const root = page.locator(".wedding-template");
      const hero = root.locator('[data-text-id="hero.groom"]');
      const heading = root.locator('[data-text-id="couple.heading"]');
      await expect(hero).toContainText("Trần Quang Huy");
      await expect(hero).toHaveCSS("font-family", new RegExp(families[template.slug].hero));
      await page.evaluate(() => document.fonts.ready);
      for (const element of [hero, heading]) {
        expect(await element.evaluate((node) => {
          const css = getComputedStyle(node);
          return document.fonts.check(`${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`, node.textContent ?? "");
        })).toBe(true);
      }
      for (const id of ["calendar.heading", "calendar.schedule.heading", "couple.heading", "story.heading", "events.heading", "gallery.heading", "rsvp.heading", "guestbook.heading", "gift.heading", "closing.heading"]) {
        const element = root.locator(`[data-text-id="${id}"]`);
        await expect(element).toHaveCSS("font-family", new RegExp(families[template.slug].heading));
        const metrics = await element.evaluate((node) => {
          const css = getComputedStyle(node);
          const box = node.getBoundingClientRect();
          return { size: parseFloat(css.fontSize), line: parseFloat(css.lineHeight), left: box.left, right: box.right };
        });
        expect(metrics.size).toBeGreaterThanOrEqual(32);
        expect(metrics.line / metrics.size).toBeGreaterThanOrEqual(1.25);
        expect(metrics.left).toBeGreaterThanOrEqual(-1);
        expect(metrics.right).toBeLessThanOrEqual(width + 1);
      }
      await expect(root.locator('[data-text-id="couple.subtitle"]')).toHaveCSS("font-size", /px/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await hero.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath("hero.png"), animations: "disabled" });
        await heading.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath("heading.png"), animations: "disabled" });
      }
      await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
      await expect(heading).toHaveCSS("font-family", new RegExp(families[template.slug].heading));
      for (const element of await root.locator(".wedding-section-heading h2, .calendar-schedule-heading, .wedding-closing > h2").all()) {
        const bounds = await element.evaluate((node) => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right }; });
        expect(bounds.left).toBeGreaterThanOrEqual(-1);
        expect(bounds.right).toBeLessThanOrEqual(width + 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }
}

test("saved typography and content overrides take precedence", async ({ page }) => {
  for (const template of templates.filter((item) => item.slug !== "the-vow")) {
    const presentation = defaultPresentation(template.slug);
    await page.goto(`/demo/${template.slug}`);
    await page.evaluate(({ slug, presentation }) => {
      localStorage.setItem(`hy:presentation:${slug}:v1`, JSON.stringify({ ...presentation, textElements: {
        "couple.heading": { content: "Kỷ niệm ngày hội ngộ", styles: { fontFamily: "montserrat", fontSize: 33, fontWeight: 700, textAlign: "right", color: "#345678", letterSpacing: 1, lineHeight: 1.5 } },
        "hero.groom": { styles: { fontFamily: "montserrat", fontSize: 29, fontWeight: 700 } },
      } }));
    }, { slug: template.slug, presentation });
    await page.reload();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const heading = page.locator('[data-text-id="couple.heading"]');
    await expect(heading).toHaveText("Kỷ niệm ngày hội ngộ");
    await expect(heading).toHaveCSS("font-family", /Cardora Montserrat/);
    await expect(heading).toHaveCSS("font-size", "33px");
    await expect(heading).toHaveCSS("font-weight", "700");
    await expect(heading).toHaveCSS("text-align", "right");
    await expect(heading).toHaveCSS("color", "rgb(52, 86, 120)");
    await expect(heading).toHaveCSS("letter-spacing", "1px");
    await expect(heading).toHaveCSS("line-height", "49.5px");
    const hero = page.locator('[data-text-id="hero.groom"]');
    await expect(hero).toHaveCSS("font-family", /Cardora Montserrat/);
    await expect(hero).toHaveCSS("font-size", "29px");
    await expect(hero).toHaveCSS("font-weight", "700");
  }
});

test("long names and headings wrap within the viewport", async ({ page }) => {
  test.setTimeout(120_000);
  const longName = "Nguyễn Thị Thu Trang Hương Minh Phương";
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const template of templates.filter((item) => item.slug !== "the-vow")) {
      const wedding = weddingForTemplate(template);
      const draft = { ...createInitialDraft(wedding), brideName: longName, groomName: longName };
      const presentation = defaultPresentation(template.slug);
      await page.goto(`/demo/${template.slug}`);
      await page.evaluate(({ slug, draft, presentation }) => {
        localStorage.setItem(`hy:draft:${slug}`, JSON.stringify(draft));
        localStorage.setItem(`hy:presentation:${slug}:v1`, JSON.stringify({ ...presentation, textElements: {
          "couple.heading": { content: "Kỷ niệm ngày hội ngộ và những khoảnh khắc yêu thương" },
        } }));
      }, { slug: template.slug, draft, presentation });
      await page.reload();
      await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
      await page.evaluate(() => document.fonts.ready);
      for (const id of ["hero.groom", "hero.bride", "couple.heading"]) {
        const element = page.locator(`[data-text-id="${id}"]`);
        await expect(element).toContainText(id === "couple.heading" ? "Kỷ niệm" : longName);
        const rects = await element.evaluate((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return Array.from(range.getClientRects(), ({ left, right }) => ({ left, right }));
        });
        for (const rect of rects) {
          expect(rect.left, `${template.slug} ${id} at ${width}px`).toBeGreaterThanOrEqual(-1);
          expect(rect.right, `${template.slug} ${id} at ${width}px`).toBeLessThanOrEqual(width + 1);
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
});

test("homepage loads only the invitation font used by the Just Married cover", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/fonts/")) requests.push(request.url()); });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every((url) => url.includes("/fonts/great-vibes/"))).toBe(true);
});
