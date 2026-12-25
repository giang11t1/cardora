import { expect, test, type Locator } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";

async function assertRenderedSections(invitation: Locator) {
  expect(await invitation.locator("section").count()).toBeGreaterThan(5);
  for (const section of await invitation.locator("section").all()) {
    await section.evaluate((node) => window.scrollTo({ top: scrollY + node.getBoundingClientRect().top, behavior: "instant" }));
    await expect.poll(() => section.evaluate((node) => {
      for (let element: Element | null = node; element; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (Number(style.opacity) < .95 || style.visibility === "hidden" || style.display === "none") return false;
      }
      return document.documentElement.scrollWidth <= innerWidth;
    })).toBe(true);
    for (const image of await section.locator("img").all()) {
      await image.evaluate((node) => window.scrollTo({ top: scrollY + node.getBoundingClientRect().top - innerHeight / 2, behavior: "instant" }));
      await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0), {
        message: `Visible Moonlit image must load: ${await image.getAttribute("src")}`,
      }).toBe(true);
    }
  }
  expect(await invitation.locator(".moonlit-finale").evaluate((node) => node.getBoundingClientRect().height)).toBeLessThanOrEqual(720);
}

test("Moonlit Garden appears on the homepage and in the detail preview", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".template-card").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Moonlit Garden", exact: true }) });
  await expect(card.locator(".template-cover")).toBeVisible();
  await expect(card.locator(".template-cover img")).toHaveAttribute("src", /moonlit-editorial/);
  await expect(card.locator(".cover-moonlit-editorial")).toHaveCSS("color", "rgb(247, 245, 239)");
  await card.screenshot({ path: test.info().outputPath("moonlit-card.png") });
  await page.goto("/templates/moonlit-garden");
  await page.locator(".detail-live-preview iframe").scrollIntoViewIfNeeded();
  const detail = page.frameLocator(".detail-live-preview iframe");
  await expect(detail.locator(".moonlit-hero [data-invitation-image-id=hero] img")).toBeVisible();
  await assertRenderedSections(detail.locator(".moonlit-editorial"));
  await page.screenshot({ path: test.info().outputPath("moonlit-detail.png"), fullPage: true });
});

for (const viewport of [320, 375, 390, 430, 768, 1024, 1440].map((width) => ({ width, height: 900 }))) {
  test(`Moonlit Garden demo at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/demo/moonlit-garden");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".moonlit-hero")).toBeVisible();
    await expect(page.locator('[data-text-id="hero.bride"]')).toBeVisible();
    await expect(page.getByText("Một đêm trăng, một lời hẹn")).toBeVisible();
    await expect(page.locator('[data-text-id="hero.title"]')).toHaveCSS("color", "rgb(247, 245, 239)");
    await expect(page.locator(".moonlit-hero [data-invitation-image-id=hero] img")).toBeVisible();
    expect(await page.locator(".moonlit-hero").evaluate((hero) => {
      const bounds = hero.getBoundingClientRect();
      return document.elementFromPoint(bounds.left + bounds.width * .8, bounds.top + bounds.height * .3)?.closest("[data-invitation-image-id]")?.getAttribute("data-invitation-image-id");
    })).toBe("hero");
    await expect(page.locator(".wedding-closing")).toBeVisible();
    await expect(page.locator(".moonlit-night-photo img")).toHaveAttribute("src", /garden-candles/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await assertRenderedSections(page.locator(".moonlit-editorial"));
    const gallery = page.locator(".module-gallery-open").first();
    await gallery.click();
    await expect(page.locator(".wedding-gallery-dialog")).toBeVisible();
    await page.getByRole("button", { name: "Đóng album ảnh" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: test.info().outputPath("moonlit-demo.png"), fullPage: true });
  });
}

for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
  test(`English Moonlit Garden fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/demo/moonlit-garden?embed=true");
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "en");
    await expect(page.locator(".moonlit-chapter").first()).toContainText("Our beginning");
    await expect(page.locator(".moonlit-date-display time")).toContainText("18");
    await expect(page.locator(".moonlit-date-display time")).toContainText("12");
    await expect(page.locator(".moonlit-date-display time")).toContainText("2027");
    await expect(page.locator(".moonlit-finale-copy")).toContainText("Under the same moon");
    await expect(page.locator(".moonlit-story-moment")).toHaveCount(3);
    await expect(page.locator(".moonlit-person")).toHaveCount(2);
    await expect(page.locator(".venue-event")).toHaveCount(3);
    await expect(page.locator("#gallery")).toHaveClass(/layout-editorial/);
    const featureRatio = await page.locator(".module-gallery-open").nth(2).locator(".module-photo").evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width / rect.height;
    });
    expect(featureRatio).toBeCloseTo(1.5, 2);
    await assertRenderedSections(page.locator(".moonlit-editorial"));
    expect(errors).toEqual([]);
  });
}

test("Moonlit Garden preserves gallery, gift QR, RSVP and guestbook interactions", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo/moonlit-garden?embed=true");
  await page.locator(".module-gallery-open").first().click();
  const gallery = page.getByRole("dialog", { name: "Album ảnh cưới" });
  await expect(gallery).toBeVisible();
  await gallery.getByRole("button", { name: "Phóng to ảnh" }).click();
  await gallery.getByRole("button", { name: "Ảnh tiếp theo" }).click();
  await expect(gallery).toContainText("2 /");
  await gallery.getByRole("button", { name: "Đóng album ảnh" }).click();
  await page.getByRole("button", { name: "Chạm để mở hộp quà" }).click();
  await expect(page.locator(".wedding-gift-dialog")).toBeVisible();
  await expect(page.locator(".wedding-gift-dialog svg").first()).toBeVisible();
  await page.keyboard.press("Escape");
  const rsvp = page.locator("#rsvp");
  await rsvp.locator('input[name="fullName"]').fill("Moonlit Guest");
  await rsvp.locator('button[type="submit"]').click();
  await expect(rsvp.locator('[role="status"]')).toBeVisible();
  const guestbook = page.locator("#guestbook");
  await guestbook.locator('input[name="name"]').fill("Moonlit Guest");
  await guestbook.locator('textarea[name="message"]').fill("Chúc hai bạn hạnh phúc!");
  await guestbook.locator('button[type="submit"]').click();
  await expect(guestbook.locator('[role="status"]')).toBeVisible();
  await expect(page.locator('.module-actions a[href*="google"]')).toHaveCount(3);
});

test("Moonlit Garden Quick Preview renders the same editorial layout", async ({ page }) => {
  await page.goto("/templates");
  const card = page.locator(".template-card").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Moonlit Garden", exact: true }) });
  await card.getByRole("button", { name: "Xem trước", exact: true }).click();
  const preview = page.frameLocator(".live-preview-modal iframe");
  await expect(preview.locator(".moonlit-editorial .moonlit-hero")).toBeVisible();
  await expect(preview.locator(".moonlit-person")).toHaveCount(2);
  await expect(preview.locator(".moonlit-finale")).toHaveCount(1);
  await assertRenderedSections(preview.locator(".moonlit-editorial"));
});

test("previously saved Moonlit content, order, theme and image edits survive the new renderer", async ({ page }) => {
  const wedding = weddingForTemplate(getTemplate("moonlit-garden")!);
  const presentation = defaultPresentation("moonlit-garden");
  const draft = { ...createInitialDraft(wedding), groomName: "Trần Thiên Phúc", brideName: "Nguyễn Ánh Dương", accent: "#713e55" };
  await page.addInitScript(({ draft, presentation }) => {
    localStorage.setItem("hy:draft:moonlit-garden", JSON.stringify(draft));
    localStorage.setItem("hy:presentation:moonlit-garden:v1", JSON.stringify({
      ...presentation,
      sectionOrder: ["hero", "story", "couple", "countdown", "gallery", "events", "rsvp", "guestbook", "gift", "closing"],
      textElements: { "couple.heading": { content: "Chuyện riêng của hai đứa", styles: { fontSize: 33, color: "#713e55" } } },
      imageTransforms: { groom: { scale: 1.2, positionX: 0.1, positionY: -0.1, fit: "cover", source: "/images/couple.jpg" } },
    }));
    localStorage.setItem("hy:invitation-images:moonlit-garden:v1", JSON.stringify({ groom: "/images/couple.jpg", "hero-background": "/images/flowers.jpg" }));
  }, { draft, presentation });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo/moonlit-garden");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator('[data-text-id="hero.groom"]')).toHaveText("Trần Thiên Phúc");
  await expect(page.locator('[data-text-id="couple.heading"]')).toHaveText("Chuyện riêng của hai đứa");
  await expect(page.locator('[data-text-id="couple.heading"]')).toHaveCSS("font-size", "33px");
  await expect(page.locator(".hero-background img")).toHaveAttribute("src", /flowers/);
  const photo = page.locator('[data-invitation-image-id="groom"] img');
  await photo.scrollIntoViewIfNeeded();
  await expect(photo).toHaveAttribute("src", /couple.jpg/);
  await expect.poll(() => photo.evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
  await expect.poll(() => page.locator(".invitation-theme").evaluate((node) => getComputedStyle(node).getPropertyValue("--invitation-primary").trim())).toBe("#713e55");
  expect(await page.locator('[data-effect-section="story"]').evaluate((node) => {
    const couple = document.querySelector('[data-effect-section="couple"]')!;
    return !!(node.compareDocumentPosition(couple) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 900 }]) {
  test(`Moonlit Garden editor at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/editor/moonlit-garden");
    const app = page.locator(".editor-app:visible");
    await expect(app).toBeVisible();
    await expect(app.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]')).toBeVisible();
    const preview = app.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await expect(preview.locator(".moonlit-editorial .moonlit-hero")).toBeVisible();
    await expect(preview.locator(".moonlit-person")).toHaveCount(2);
    expect(await preview.locator("html").evaluate((node) => node.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: test.info().outputPath("moonlit-editor.png"), fullPage: true });
  });
}
