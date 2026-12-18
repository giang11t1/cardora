import { expect, test } from "@playwright/test";
import { defaultPresentation } from "../src/lib/wedding-document";
import type { TemplateSlug } from "../src/lib/catalog";

const slugs = ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"];
const iframeSelector = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';

for (const mobile of [false, true]) test(`${mobile ? "mobile" : "desktop"} particles follow the visible editor viewport across all nine templates`, async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
  await page.addInitScript((presentations) => {
    for (const [slug, value] of presentations) localStorage.setItem(`hy:presentation:${slug}:v1`, JSON.stringify(value));
  }, slugs.map((slug) => {
    const value = defaultPresentation(slug as TemplateSlug);
    return [slug, { ...value, effects: { ...value.effects, falling: { enabled: true, preset: "hearts", density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true } } }] as const;
  }));
  for (const slug of slugs) {
    await page.goto(`/editor/${slug}`);
    const iframe = page.locator(iframeSelector);
    const frame = page.frameLocator(iframeSelector);
    const overlay = frame.locator(".invitation-theme > .wedding-ambient");
    await expect(overlay).toHaveCount(1);
    await expect.poll(() => iframe.evaluate((element) => element.clientHeight)).toBeGreaterThan(3000);
    await overlay.evaluate((element) => {
      element.setAttribute("data-scroll-identity", "original");
      element.firstElementChild!.setAttribute("data-scroll-identity", "original");
      element.getAnimations({ subtree: true }).forEach((animation) => {
        if (animation.effect instanceof KeyframeEffect && animation.effect.target === element.firstElementChild) animation.currentTime = 4000;
      });
    });
    const initialStart = await overlay.locator(".falling-particle").first().evaluate((element) => element.getAnimations()[0].startTime);
    for (const section of ["#wedding-calendar", "#gallery", ".wedding-closing"]) {
      await frame.locator(section).first().evaluate((target) => {
        const iframe = window.frameElement as HTMLIFrameElement;
        const workspace = iframe.closest(".editor-canvas-scroll")!;
        const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
        workspace.scrollTop += iframe.getBoundingClientRect().top + target.getBoundingClientRect().top * scale - workspace.getBoundingClientRect().top;
      });
      await expect.poll(() => overlay.evaluate((element) => {
        const iframe = window.frameElement as HTMLIFrameElement;
        const workspace = iframe.closest(".editor-canvas-scroll")!;
        const outer = workspace.getBoundingClientRect();
        const iframeRect = iframe.getBoundingClientRect();
        const scale = iframeRect.width / iframe.offsetWidth;
        const rect = element.getBoundingClientRect();
        const top = iframeRect.top + rect.top * scale;
        const height = parseFloat(getComputedStyle(element.closest(".invitation-theme")!).getPropertyValue("--editor-viewport-height"));
        return Math.abs(top - Math.max(outer.top, iframeRect.top)) < 2
          && Math.abs(rect.height - height) < 1
          && rect.height < iframe.clientHeight / 2
          && iframeRect.top + rect.bottom * scale <= outer.bottom + 1
          && iframeRect.left + rect.left * scale >= outer.left - 1
          && iframeRect.left + rect.right * scale <= outer.right + 1;
      })).toBe(true);
      await expect(overlay).toHaveAttribute("data-scroll-identity", "original");
      await expect(overlay.locator(".falling-particle").first()).toHaveAttribute("data-scroll-identity", "original");
      expect(await overlay.locator(".falling-particle").first().evaluate((element) => element.getAnimations()[0].startTime)).toBe(initialStart);
      await expect(overlay).toHaveCSS("pointer-events", "none");
      await expect(overlay).toHaveCSS("overflow", "hidden");
      await expect.poll(() => overlay.evaluate((element) => {
        const area = element.getBoundingClientRect();
        return Array.from(element.children).some((particle) => {
          const rect = particle.getBoundingClientRect();
          return Number(getComputedStyle(particle).opacity) > 0 && rect.bottom > area.top && rect.top < area.bottom;
        });
      })).toBe(true);
    }
    expect(await frame.locator("html").evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator(".wedding-ambient")).toHaveCount(0);
  }
});

for (const mobile of [false, true]) test(`${mobile ? "mobile" : "desktop"} demo particles remain fixed through middle and bottom scrolling`, async ({ page }) => {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
  await page.goto("/demo/just-married");
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  const overlay = page.locator(".invitation-theme > .wedding-ambient");
  await expect(overlay).toHaveCount(1);
  await overlay.evaluate((element) => element.setAttribute("data-scroll-identity", "original"));
  const initialStart = await overlay.locator(".falling-particle").first().evaluate((element) => element.getAnimations()[0].startTime);
  for (const section of ["#gallery", ".wedding-closing"]) {
    await page.locator(section).first().evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
    await expect.poll(() => overlay.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.top === 0 && rect.left === 0 && Math.abs(rect.height - innerHeight) < 1 && Math.abs(rect.width - innerWidth) < 1;
    })).toBe(true);
    await expect(overlay).toHaveAttribute("data-scroll-identity", "original");
    expect(await overlay.locator(".falling-particle").first().evaluate((element) => element.getAnimations()[0].startTime)).toBe(initialStart);
    await expect(overlay).toHaveCSS("pointer-events", "none");
  }
});

for (const mobile of [false, true]) test(`${mobile ? "mobile" : "desktop"} detail preview clips particles to its iframe at the middle and bottom`, async ({ page }) => {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
  await page.goto("/templates/just-married");
  const stage = page.getByLabel("Xem trước trực tiếp Just Married");
  await stage.getByRole("button", { name: "Tạm dừng", exact: true }).click();
  const frame = stage.frameLocator("iframe");
  const overlay = frame.locator(".invitation-theme > .wedding-ambient");
  await expect(overlay).toHaveCount(1);
  await overlay.evaluate((element) => element.setAttribute("data-scroll-identity", "original"));
  for (const selector of ["#gallery", ".wedding-closing"]) {
    await frame.locator(selector).first().evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
    expect(await overlay.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.top === 0 && rect.left === 0 && Math.abs(rect.height - innerHeight) < 1 && Math.abs(rect.width - innerWidth) < 1;
    })).toBe(true);
    await expect(overlay).toHaveAttribute("data-scroll-identity", "original");
    await expect(overlay).toHaveCSS("pointer-events", "none");
  }
  await expect(page.locator(".wedding-ambient")).toHaveCount(0);
});
