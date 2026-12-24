import { expect, test } from "@playwright/test";
import { defaultPresentation } from "../src/lib/wedding-document";
import { createInitialDraft } from "../src/lib/draft";
import { getTemplate } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";

for (const width of [390, 1440]) {
  test(`Eternity romantic typography, Vietnamese names and overrides at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const presentation = defaultPresentation("the-eternity");
    const draft = createInitialDraft(weddingForTemplate(getTemplate("the-eternity")!));
    draft.groomName = "Nguyễn Đặng Quang Huy";
    draft.brideName = "Nguyễn Thị Thu Trang";
    await page.goto("/demo/the-eternity");
    await page.evaluate(({ draft }) => localStorage.setItem("hy:draft:the-eternity", JSON.stringify(draft)), { draft });
    await page.reload();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await page.evaluate(() => document.fonts.ready);
    const root = page.locator(".wedding-eternity");
    for (const id of ["calendar.heading", "calendar.schedule.heading", "couple.heading", "story.heading",
      "gallery.heading", "events.heading", "rsvp.heading", "guestbook.heading", "gift.heading", "closing.heading"]) {
      const heading = root.locator(`[data-text-id="${id}"]`);
      await expect(heading).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
      await expect(heading).toHaveCSS("font-weight", "500");
      await heading.scrollIntoViewIfNeeded();
      const metrics = await heading.evaluate((node) => {
        const style = getComputedStyle(node), range = document.createRange();
        range.selectNodeContents(node);
        return {
          size: parseFloat(style.fontSize), line: parseFloat(style.lineHeight),
          rects: Array.from(range.getClientRects(), ({ left, right }) => ({ left, right })),
          loaded: document.fonts.check(`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, node.textContent ?? ""),
        };
      });
      expect(metrics.loaded).toBe(true);
      expect(metrics.size).toBeGreaterThanOrEqual(32);
      expect(metrics.size).toBeLessThanOrEqual(48);
      expect(metrics.line / metrics.size).toBeCloseTo(1.35, 4);
      for (const rect of metrics.rects) {
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.right).toBeLessThanOrEqual(width);
      }
    }
    await expect(root.locator('[data-text-id="couple.subtitle"]')).toHaveCSS("font-family", /Cardora Lora/);
    await expect(root.locator('[data-text-id="couple.subtitle"]')).toHaveCSS("font-style", "italic");
    await expect(root.locator('[data-text-id="hero.title"]')).toHaveCSS("font-family", /Cardora Lora/);
    await expect(root.locator('#rsvp input[name="fullName"]')).toHaveCSS("font-style", "normal");
    await expect(root.locator('[data-text-id="hero.groom"]')).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("eternity-sections.png"), fullPage: true, animations: "disabled" });
    await root.locator('[data-text-id="hero.groom"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("eternity-cover.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Chạm để mở hộp quà" }).click();
    const dialog = page.getByRole("dialog", { name: "Hộp quà mừng cưới" });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("h2")).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
    await expect(dialog.locator(".gift-dialog-header p")).toHaveCSS("font-family", /Cardora Lora/);
    await page.screenshot({ path: info.outputPath("eternity-gift.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Đóng hộp quà", exact: true }).click();
    await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
    await expect(root.locator('[data-text-id="couple.heading"]')).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(({ presentation }) => localStorage.setItem("hy:presentation:the-eternity:v1", JSON.stringify({
      ...presentation, textElements: {
        "couple.heading": { content: "Kỷ niệm ngày hội ngộ", styles: { fontFamily: "montserrat", fontSize: 33, fontWeight: 700, color: "#345678", lineHeight: 1.5 } },
        "hero.groom": { styles: { fontFamily: "lora", fontSize: 35, fontStyle: "italic" } },
      },
    })), { presentation });
    await page.reload();
    await page.getByRole("button", { name: /Mở thiệp cưới|Open invitation/ }).click();
    const heading = page.locator('[data-text-id="couple.heading"]');
    await expect(heading).toHaveCSS("font-family", /Cardora Montserrat/);
    await expect(heading).toHaveCSS("font-size", "33px");
    await expect(heading).toHaveCSS("font-weight", "700");
    await expect(heading).toHaveCSS("line-height", "49.5px");
    await expect(heading).toHaveCSS("color", "rgb(52, 86, 120)");
    await expect(page.locator('[data-text-id="hero.groom"]')).toHaveCSS("font-family", /Cardora Lora/);
    await expect(page.locator('[data-text-id="hero.groom"]')).toHaveCSS("font-size", "35px");
    await page.evaluate(() => {
      const draft = JSON.parse(localStorage.getItem("hy:draft:the-eternity")!);
      draft.groomName = "Nguyễn Đặng Trần Quang Huy Minh Phương";
      draft.brideName = "Nguyễn Thị Thu Trang Hương Minh Phương";
      localStorage.setItem("hy:draft:the-eternity", JSON.stringify(draft));
    });
    await page.reload();
    await page.getByRole("button", { name: /Mở thiệp cưới|Open invitation/ }).click();
    for (const id of ["hero.groom", "hero.bride"]) {
      const rects = await page.locator(`[data-text-id="${id}"]`).evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return Array.from(range.getClientRects(), ({ left, right }) => ({ left, right }));
      });
      for (const rect of rects) {
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.right).toBeLessThanOrEqual(width);
      }
    }
  });
}

test("Eternity typography stays consistent in storefront and both editor previews", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const thumbnail = page.locator(".cover-the-eternity .cover-luxury h3").first();
  await expect(thumbnail).toHaveCSS("font-family", /Cormorant/);
  await expect(thumbnail).toHaveCSS("font-weight", "500");
  await page.goto("/templates/the-eternity");
  await expect(page.frameLocator(".detail-cover iframe").locator('[data-text-id="hero.groom"]')).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
  await page.goto("/editor/the-eternity");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
  const heading = frame.locator('[data-text-id="couple.heading"]');
  await expect(heading).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
  await expect(frame.locator('[data-text-id="hero.groom"]')).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
  await page.locator(".editor-app:visible").getByRole("button", { name: "Máy tính", exact: true }).click();
  await expect(heading).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
  await expect(heading).toHaveCSS("font-weight", "500");
});
