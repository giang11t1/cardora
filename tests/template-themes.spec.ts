import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { themeVariants } from "../src/lib/template-themes";
import { observeAudio, activeCount } from "./wedding-music-fixture";

async function detailFrame(page: Page) {
  const element = page.locator(".detail-live-preview iframe");
  await expect(element).toBeVisible();
  const frame = await (await element.elementHandle())!.contentFrame();
  if (!frame) throw new Error("Missing invitation frame");
  await expect(frame.locator(".invitation-theme")).toBeVisible();
  return frame;
}
test.beforeEach(async ({ page }) => { await page.addInitScript(observeAudio); });

test("all collection cards select independently without navigation, resizing, or changing photos", async ({ page }) => {
  await page.goto("/templates");
  const selected: string[] = [];
  for (const template of templates) {
    const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true }) });
    const before = await card.evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight, photo: element.querySelector("img")?.getAttribute("src") }));
    const variant = themeVariants(template)[1];
    await card.getByRole("button", { name: variant.name, exact: true }).click();
    await expect(page).toHaveURL("/templates");
    await expect(card.getByRole("button", { name: variant.name, exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(card.locator(".template-cover")).toHaveAttribute("data-theme-variant", variant.id);
    await expect(card.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true })).toHaveAttribute("href", `/templates/${template.slug}?theme=${variant.id}`);
    expect(await card.evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight, photo: element.querySelector("img")?.getAttribute("src") }))).toEqual(before);
    selected.push(variant.id);
  }
  expect(await page.locator(".template-card:visible .template-cover").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-theme-variant")))).toEqual(selected);
  expect(await activeCount(page)).toBe(0);
});

for (const template of templates) {
  test(`${template.slug}: Detail live theme updates every section without replacing the document, scroll or audio`, async ({ page }, testInfo) => {
    const variant = themeVariants(template)[1];
    await page.goto(`/templates/${template.slug}`);
    const frame = await detailFrame(page);
    // Manual scrolling pauses the automatic cinematic loop without disabling effects.
    await frame.locator("main").dispatchEvent("touchstart");
    await frame.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; scrollTo(0, 900); Reflect.set(window, "themeDocumentMarker", document); });
    await expect.poll(() => frame.evaluate(() => scrollY)).toBe(900);
    const position = await frame.evaluate(() => scrollY);
    const photo = await frame.locator("img").first().getAttribute("src");
    await expect.poll(() => page.evaluate(() => window.musicTestAudio?.length ?? 0)).toBeGreaterThan(0);
    const audio = await page.evaluate(() => window.musicTestAudio!.length);
    const header = await page.locator("header").first().evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.locator(".detail-copy").getByRole("button", { name: variant.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`theme=${variant.id}`));
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", variant.id);
    expect(await frame.evaluate(() => Reflect.get(window, "themeDocumentMarker") === document)).toBe(true);
    expect(await frame.evaluate(() => scrollY)).toBe(position);
    expect(await frame.locator("img").first().getAttribute("src")).toBe(photo);
    expect(await page.evaluate(() => window.musicTestAudio!.length)).toBe(audio);
    expect(await page.locator("header").first().evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(header);
    for (const selector of [".wedding-template", ".story-section", ".wedding-month", "#events", "#rsvp", ".gift-section", ".wedding-closing"]) {
      await expect(frame.locator(selector)).toHaveCount(1);
      expect(await frame.locator(selector).evaluate((element) => getComputedStyle(element).getPropertyValue("--invitation-background").trim())).toBe(variant.tokens.background);
    }
    const rgb = (hex: string) => `rgb(${[1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)).join(", ")})`;
    await expect(frame.locator(".wedding-template")).toHaveCSS("background-color", rgb(variant.tokens.background));
    if (template.slug === "moonlit-garden") {
      await expect(frame.locator(".moonlit-date-chapter")).toHaveCSS("background-color", rgb(variant.tokens.secondary));
      await expect(frame.locator(".moonlit-finale h3")).toHaveCSS("color", "rgb(247, 245, 239)");
    } else {
      await expect(frame.locator(".story-section")).toHaveCSS("background-color", rgb(variant.tokens.secondary));
      await expect(frame.locator(".wedding-month")).toHaveCSS("background-color", rgb(variant.tokens.surface));
      await expect(frame.locator(".wedding-closing")).toHaveCSS("background-color", rgb(variant.tokens.secondary));
      await expect(frame.locator(".wedding-closing h3")).toHaveCSS("color", rgb(variant.tokens.heading));
    }
    await frame.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
    await frame.getByLabel("Tên trên lời chúc").fill("Khách chọn màu");
    await frame.getByLabel("Lời chúc nổi").fill("Chúc hai bạn hạnh phúc bên nhau!");
    await frame.locator(".wish-compose[open]").getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
    await expect(frame.locator(".floating-wish-bubble").last()).toContainText("Khách chọn màu");
    await page.goBack();
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "original");
    await page.goForward();
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", variant.id);
    await expect(page.locator(".detail-actions").getByRole("button", { name: "Dùng mẫu này", exact: true })).toBeEnabled();
    await expect(page.getByRole("link", { name: "Mở demo trực tiếp", exact: true })).toHaveAttribute("href", new RegExp(`[?&]theme=${variant.id}(?:&|$)`));
    for (const additional of themeVariants(template).slice(2)) {
      await page.locator(".detail-copy").getByRole("button", { name: additional.name, exact: true }).click();
      await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", additional.id);
      await expect(frame.locator(".story-section")).toHaveCSS("background-color", rgb(additional.tokens.secondary));
      await expect(frame.locator(".wedding-closing h3")).toHaveCSS("color", rgb(additional.tokens.heading));
      expect(await frame.evaluate(() => Reflect.get(window, "themeDocumentMarker") === document)).toBe(true);
    }
    if (template.slug === "our-film" || template.slug === "hy-su") await page.locator(".detail-cover").screenshot({ path: testInfo.outputPath(`${template.slug}-variant.png`) });
  });
}

test("Homepage selection reaches Detail, Demo and a persisted Editor; existing personalized styles win", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Dear Love", exact: true }) }).first();
  const swatch = card.getByRole("button", { name: "Vải lanh", exact: true });
  await swatch.focus();
  await page.keyboard.press("Enter");
  await expect(swatch).toHaveAttribute("aria-pressed", "true");
  await card.getByRole("link", { name: "Xem chi tiết mẫu Dear Love", exact: true }).click();
  await expect((await detailFrame(page)).locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "linen");
  await page.getByRole("link", { name: "Mở demo trực tiếp", exact: true }).click();
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(page.locator(".invitation-theme:visible")).toHaveAttribute("data-theme-variant", "linen");
  await page.getByRole("link", { name: "Chỉnh sửa", exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1") ?? "{}").themeVariant)).toBe("linen");
  await page.reload();
  const frame = page.frameLocator(".editor-app iframe");
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "linen");
  await page.evaluate(() => {
    const key = "hy:presentation:dear-love:v1";
    const saved = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...saved, textElements: { "hero.bride": { styles: { color: "#123456" } } } }));
  });
  await page.goto("/editor/dear-love?theme=rosewood");
  await expect(page.frameLocator(".editor-app iframe").locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "linen");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).textElements["hero.bride"].styles.color)).toBe("#123456");
  await page.getByRole("button", { name: "Trang bìa", exact: true }).click();
  await page.getByRole("button", { name: "Gỗ hồng", exact: true }).click();
  await expect(page.frameLocator(".editor-app iframe").locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "rosewood");
  await expect(page.frameLocator(".editor-app iframe").locator('[data-text-id="hero.bride"]')).toHaveCSS("color", "rgb(18, 52, 86)");
});

test("selected silent hover preview is a single renderer and touch modal creates a themed UUID draft", async ({ page, browser }) => {
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").first();
  await card.getByRole("button", { name: "Vàng champagne", exact: true }).click();
  await card.locator(".template-preview-thumbnail").hover();
  await expect(card.locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  const hover = page.frames().find((frame) => frame.url().includes("/thumbnail/hy-su"))!;
  await expect(hover.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "champagne");
  await hover.evaluate(() => Reflect.set(window, "hoverThemeMarker", document));
  await card.getByRole("button", { name: "Lụa ngà", exact: true }).click();
  await expect(hover.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "ivory");
  expect(await hover.evaluate(() => Reflect.get(window, "hoverThemeMarker") === document)).toBe(true);
  await expect(page.locator(".template-hover-frame")).toHaveCount(1);
  expect(await activeCount(page)).toBe(0);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mobile = await context.newPage();
  await mobile.goto("/templates");
  const mobileCard = mobile.locator(".template-card:visible").first();
  await mobileCard.getByRole("button", { name: "Vàng champagne", exact: true }).tap();
  await expect(mobile).toHaveURL(/\/templates$/);
  await mobileCard.locator(".template-preview-thumbnail").tap();
  const dialog = mobile.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  await expect(dialog).toBeVisible();
  await expect(mobile.frameLocator(".live-preview-modal iframe").locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "champagne");
  await dialog.getByRole("button", { name: "Dùng mẫu này", exact: true }).click();
  await expect(mobile).toHaveURL(/\/editor\/[a-f0-9-]+\?theme=champagne$/);
  await expect(mobile.frameLocator(".editor-app iframe").locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "champagne");
  await context.close();
});

test("invalid query and a legacy customized draft keep the original theme", async ({ page }) => {
  await page.goto("/demo/hy-su?readOnly=true&theme=not-a-theme");
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(page.locator(".invitation-theme:visible")).toHaveAttribute("data-theme-variant", "original");
  await page.evaluate(() => localStorage.setItem("hy:project-name:hy-su:v1", JSON.stringify("Bản nháp cũ")));
  await page.goto("/editor/hy-su?theme=champagne");
  await expect(page.frameLocator(".editor-app iframe").locator(".invitation-theme")).toHaveAttribute("data-theme-variant", "original");
  expect(await page.evaluate(() => localStorage.getItem("hy:presentation:hy-su:v1"))).toBeNull();
});
