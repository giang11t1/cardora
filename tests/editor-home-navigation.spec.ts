import { expect, test, type Page } from "@playwright/test";
import { activeCount, observeAudio } from "./wedding-music-fixture";

async function homepage(page: Page) {
  await expect(page).toHaveURL("/");
  await expect.poll(() => page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).overflowY,
    body: getComputedStyle(document.body).overflowY,
  }))).toEqual({ html: "visible", body: "visible" });
  const hero = page.locator(".studio-hero:visible");
  await hero.scrollIntoViewIfNeeded();
  for (const image of await hero.locator("img").all()) {
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
  const logo = page.locator(".site-header:visible .cardora-logo");
  await expect(logo).toBeVisible();
  await expect(logo.locator("image")).toHaveAttribute("href", "/images/logo.svg");
  expect(await logo.evaluate(async (element) => {
    const image = new Image();
    image.src = element.querySelector("image")!.getAttribute("href")!;
    await image.decode();
    return image.naturalWidth > 0 && element.getBoundingClientRect().width > 0;
  })).toBe(true);
  await page.mouse.move(5, 400);
  await page.mouse.wheel(0, 900);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  const cards = page.locator(".template-card:visible");
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.locator("img").evaluateAll((images) =>
      images.length > 0 && images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0),
    )).toBe(true);
  }
  if (page.viewportSize()!.width > 700) {
    const card = cards.first();
    await card.hover();
    await expect(card.locator(".template-hover-frame")).toBeAttached();
    await page.mouse.move(5, 200);
    await expect(card.locator(".template-hover-frame")).toHaveCount(0);
  }
  await expect.poll(() => activeCount(page)).toBe(0);
}

for (const mobile of [false, true]) {
  test(`${mobile ? "mobile" : "desktop"}: five client navigation cycles isolate Editor scrolling and preserve Homepage images`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
    const errors: string[] = [];
    const failedImages: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      if (response.request().resourceType() === "image" && response.status() >= 400) failedImages.push(`${response.status()} ${response.url()}`);
    });
    await page.addInitScript(observeAudio);
    await page.goto("/");
    await homepage(page);
    for (let cycle = 0; cycle < 5; cycle++) {
      await page.locator('a[href="/editor/the-eternity"]:visible').click();
      await expect(page).toHaveURL("/editor/the-eternity");
      const workspace = page.locator(".editor-canvas-scroll:visible");
      const iframe = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
      const invitation = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
      await expect(invitation.locator('[data-text-id="hero.bride"]')).toBeAttached();
      await expect.poll(() => workspace.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(1000);
      await workspace.hover();
      await page.mouse.wheel(0, 1000);
      await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);
      await expect(page.locator(".editor-topbar:visible")).toBeInViewport();
      await expect(page.locator(".editor-canvas-controls:visible")).toBeInViewport();
      expect(await iframe.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(1000);
      const name = page.getByRole("textbox", { name: "Tên thiệp", exact: true });
      if (cycle === 0) await name.fill("Thiệp được giữ sau điều hướng");
      else await expect(name).toHaveValue("Thiệp được giữ sau điều hướng");
      await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
      const dialog = page.locator(".publishing-dialog[open]");
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
      const workspacePosition = await workspace.evaluate((element) => element.scrollTop);
      await page.mouse.move(5, 400);
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(150);
      expect(await workspace.evaluate((element) => element.scrollTop)).toBe(workspacePosition);
      await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
      await expect(page.locator(".publishing-dialog")).toHaveCount(0);
      await page.getByRole("link", { name: "Cardora — trang chủ", exact: true }).click();
      await homepage(page);
      if (cycle === 0 || cycle === 4) {
        await page.goBack();
        await expect(page).toHaveURL("/editor/the-eternity");
        await expect(name).toHaveValue("Thiệp được giữ sau điều hướng");
        await page.goForward();
        await homepage(page);
      }
    }
    expect(errors).toEqual([]);
    expect(failedImages).toEqual([]);
  });
}
