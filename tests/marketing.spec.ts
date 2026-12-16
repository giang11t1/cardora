import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`marketing header remains usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const header = page.getByRole("banner");
    const logo = header.getByRole("link", { name: "Cardora — trang chủ" });
    const cta = header.locator(".header-cta");
    const initialLogo = await logo.boundingBox();
    const initialCta = await cta.boundingBox();
    expect(initialLogo!.x + initialLogo!.width).toBeLessThanOrEqual(initialCta!.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const hero = page.getByRole("main").locator(".studio-hero");
    const before = await hero.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
    await page.evaluate(() => window.scrollTo(0, 650));
    await expect(header).toHaveClass(/is-scrolled/);
    await expect(page.getByRole("button", { name: "Về đầu trang" })).toBeVisible();
    await expect(cta).toBeVisible();
    expect(await header.evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
    const after = await hero.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
    expect(after).toBeCloseTo(before, 0);
    if (width <= 768) {
      const menu = header.getByRole("button", { name: "Mở menu" });
      const box = await menu.boundingBox();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      const nav = header.locator("#mobile-nav");
      await expect(nav).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(nav).not.toBeVisible();
    }
    await page.getByRole("button", { name: "Về đầu trang" }).click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5);
  });
}

test("marketing typography and motion respect user preferences", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const main = page.getByRole("main");
  expect(await main.locator(".studio-hero-copy > p").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
  expect(await page.getByRole("banner").locator(".desktop-nav a").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(15);
  await expect(main.locator(".studio-hero-copy h1")).toBeVisible();
  expect(await main.locator(".hero-letter-main").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await page.goto("/editor/dear-love");
  await expect(page.getByRole("banner").locator("..")).not.toHaveClass(/marketing/);
});

test("cinematic hero uses Vietnamese-ready marketing fonts and working invitation previews", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const hero = page.locator(".studio-hero:visible");
  await expect(hero.getByRole("heading", { level: 1 })).toHaveText("Ngày mình chung đôi, gửi bằng một lời mời riêng.");
  await expect(hero.getByRole("link", { name: /Khám phá mẫu thiệp/ })).toHaveAttribute("href", "#collection");
  expect(await hero.locator("h1").evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Cormorant");
  expect(await hero.locator("h1 em").evaluate((element) => getComputedStyle(element).fontStyle)).toBe("italic");
  expect(await page.evaluate(async () => (await document.fonts.load('400 24px "Cormorant Garamond"', "Ngày mình chung đôi, lời mời riêng")).length)).toBeGreaterThan(0);
  expect(await page.evaluate(async () => (await document.fonts.load('italic 400 24px "Cormorant Garamond"', "gửi bằng một lời mời riêng")).length)).toBeGreaterThan(0);
  expect(await hero.locator(".studio-hero-background img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await hero.getByRole("button", { name: "Xem trước mẫu Dear Love" }).click();
  await expect(page.locator(".live-preview-modal")).toBeVisible();
});

test("hero remains readable without motion on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const hero = page.locator(".studio-hero:visible");
  await expect(hero.getByRole("link", { name: /Tạo thiệp miễn phí/ })).toBeVisible();
  await expect(hero.getByRole("button", { name: "Xem trước mẫu Dear Love" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(await hero.locator(".hero-card-main").evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
});

test("desktop hero responds to pointer and scroll without intercepting scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const hero = page.locator(".studio-hero:visible");
  await page.mouse.move(1100, 400);
  await expect.poll(() => hero.locator(".hero-invitation-tilt").evaluate((element) => element.style.getPropertyValue("--tilt-y"))).not.toBe("");
  await page.evaluate(() => window.scrollTo({ top: 300, behavior: "instant" }));
  await expect.poll(() => hero.evaluate((element) => parseFloat(element.style.getPropertyValue("--hero-parallax")))).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
