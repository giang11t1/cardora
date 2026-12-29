import { expect, test, type Page } from "@playwright/test";
import { activeCount, advancing, audioState, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

async function viewport(page: Page, height: number, top = 0, scale = 1) {
  await page.evaluate(({ height, top, scale }) => {
    const visual = window.visualViewport!;
    for (const [key, value] of Object.entries({ height, offsetTop: top, scale })) Object.defineProperty(visual, key, { configurable: true, value });
    visual.dispatchEvent(new Event("resize"));
    visual.dispatchEvent(new Event("scroll"));
  }, { height, top, scale });
}

for (const size of [{ width: 320, height: 720 }, { width: 430, height: 932 }, { width: 740, height: 430 }]) {
  test(`keyboard maximizes the form and restores sheet state at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/editor/dear-love");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    const app = page.locator(".editor-app"), panel = page.locator(".editor-panel-content"), sheet = page.locator(".editor-toolpanel");
    const input = page.locator(".module-event-editor").last().getByLabel("Tên sự kiện", { exact: true });
    const originalSheet = await sheet.getAttribute("data-sheet");
    const frame = page.locator(".editor-canvas iframe").first();
    const iframe = await frame.elementHandle();
    const frameSource = await frame.getAttribute("src");
    const preview = await page.locator(".editor-canvas-scroll").evaluate((element) => { element.scrollTop = 140; return element.scrollTop; });
    let navigations = 0;
    page.on("framenavigated", (child) => { if (child !== page.mainFrame() && child.url().includes("/demo/")) navigations++; });
    await input.focus();
    const height = Math.round(size.height * 0.55);
    for (let cycle = 0; cycle < 3; cycle++) {
      await viewport(page, height, 18);
      await expect(app).toHaveAttribute("data-keyboard-open", "");
      await expect(page.locator(".editor-toolrail")).toBeHidden();
      await expect.poll(() => app.evaluate((element) => Math.round(element.getBoundingClientRect().top))).toBe(18);
      await expect.poll(() => app.evaluate((element) => Math.round(element.getBoundingClientRect().height))).toBe(height);
      await expect.poll(() => input.evaluate((element) => {
        const box = element.getBoundingClientRect(), scroll = element.closest(".editor-panel-content")!.getBoundingClientRect();
        return box.top >= scroll.top && box.bottom <= scroll.bottom;
      })).toBe(true);
      expect(await panel.evaluate((element) => element.clientHeight)).toBeGreaterThan(height - 125);
      await input.fill(`Lễ cưới Việt Nam English ${cycle}`);
      await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      const save = page.locator(".module-event-editor").last().getByRole("button", { name: "Lưu buổi lễ", exact: true });
      const button = (await save.boundingBox())!, bounds = (await panel.boundingBox())!;
      expect(button.y + button.height).toBeLessThanOrEqual(bounds.y + bounds.height);
      await viewport(page, size.height);
      await expect(app).not.toHaveAttribute("data-keyboard-open");
      await expect(page.locator(".editor-toolrail")).toBeVisible();
      await expect(sheet).toHaveAttribute("data-sheet", originalSheet!);
      await expect(input).toHaveValue(`Lễ cưới Việt Nam English ${cycle}`);
      await input.focus();
    }
    expect(await page.locator(".editor-canvas-scroll").evaluate((element) => element.scrollTop)).toBe(preview);
    expect(await iframe!.evaluate((element) => element.isConnected)).toBe(true);
    expect(await frame.getAttribute("src")).toBe(frameSource);
    expect(navigations).toBe(0);
    await iframe!.dispose();
  });
}

test("all mobile tools use keyboard mode without changing tabs or zoom permissions", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  const tools = ["Trang bìa", "Thông tin", "Hình ảnh", "Tiện ích", "Âm nhạc", "Quà mừng cưới", "Lời chúc trực tiếp", "Hiệu ứng"];
  for (const name of tools) {
    if (tools.indexOf(name) < 4) await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name, exact: true }).click();
    else {
      await page.getByRole("button", { name: "Thêm công cụ", exact: true }).click();
      await page.locator(".editor-more-tools-menu").getByRole("button", { name, exact: true }).click();
    }
    const field = page.locator('.editor-panel-content input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]):not([type="color"]), .editor-panel-content textarea, .editor-panel-content select').filter({ visible: true }).first();
    if (!await field.count()) continue; // Some tools contain only image-upload buttons.
    await field.focus();
    expect(await field.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
    await viewport(page, 430);
    await expect(page.locator(".editor-app")).toHaveAttribute("data-keyboard-open", "");
    await expect(page.locator(".editor-panel-heading h2")).toHaveText(name);
    await viewport(page, 844);
    await expect(page.locator(".editor-app")).not.toHaveAttribute("data-keyboard-open");
  }
  await viewport(page, 400, 0, 2);
  await expect(page.locator(".editor-app")).not.toHaveAttribute("data-keyboard-open");
  expect(await page.locator('meta[name="viewport"]').getAttribute("content")).not.toContain("user-scalable=no");
});

test("fallback innerHeight handles keyboard and desktop remains unchanged", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(window, "visualViewport", { configurable: true, value: null }));
  await page.goto("/editor/dear-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.locator(".module-event-editor").first().getByLabel("Tên sự kiện", { exact: true }).focus();
  await page.evaluate(() => { Object.defineProperty(window, "innerHeight", { configurable: true, value: 440 }); window.dispatchEvent(new Event("resize")); });
  await expect(page.locator(".editor-app")).toHaveAttribute("data-keyboard-open", "");
  await page.evaluate(() => { Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 }); window.dispatchEvent(new Event("resize")); });
  await expect(page.locator(".editor-app")).not.toHaveAttribute("data-keyboard-open");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".editor-app")).not.toHaveAttribute("data-keyboard-open");
  await expect.poll(() => page.locator(".editor-app").evaluate((element) => getComputedStyle(element).position)).not.toBe("fixed");
});

for (const template of ["the-dear-my-love", "moonlit-garden", "the-vow", "the-eternity", "hy-su"]) {
  test(`${template} keeps multiline fields and pasted Maps URLs visible`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/editor/${template}`);
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    const add = page.getByRole("button", { name: "Thêm sự kiện", exact: true });
    await expect(add).toBeVisible();
    if (!await page.locator(".editor-panel-content .module-event-editor:visible").count()) await add.click();
    const ceremony = page.locator(".editor-panel-content .module-event-editor:visible").last();
    const address = ceremony.getByRole("textbox", { name: "Địa chỉ đầy đủ", exact: true });
    await address.focus();
    await viewport(page, 430, 25);
    await address.fill("Địa chỉ tiếng Việt\nEnglish address\nSecond line");
    const maps = ceremony.getByLabel("Liên kết Google Maps", { exact: true });
    await maps.focus();
    await maps.evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "Địa điểm\nhttps://www.google.com/maps/search/?api=1&query=Venue");
      element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    });
    await expect(maps).toHaveValue("https://www.google.com/maps/search/?api=1&query=Venue");
    await expect.poll(() => maps.evaluate((element) => {
      const box = element.getBoundingClientRect(), panel = element.closest(".editor-panel-content")!.getBoundingClientRect();
      return box.top >= panel.top && box.bottom <= panel.bottom;
    })).toBe(true);
    await viewport(page, 844);
    await expect(address).toHaveValue("Địa chỉ tiếng Việt\nEnglish address\nSecond line");
  });
}

test("keyboard updates keep the native audio instance playing without new save requests", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(observeAudio);
  await mockManagedMusic(page, ["demo:ngay-dau-tien"]);
  await page.goto("/editor/just-married");
  const toggle = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').contentFrame().locator(".wedding-music-toggle");
  await expect(toggle).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.musicTestAudio?.some((audio) => !!audio.src))).toBe(true);
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
  await advancing(page);
  const audio = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  let saves = 0;
  page.on("request", (request) => { if (request.url().includes("/api/invitations") && request.method() !== "GET") saves++; });
  const field = page.locator(".module-event-editor").last().getByLabel("Tên sự kiện", { exact: true });
  await field.focus();
  const before = (await audioState(page))!.time;
  await viewport(page, 440);
  await expect(page.locator(".editor-app")).toHaveAttribute("data-keyboard-open", "");
  await field.fill("Lễ cưới cập nhật");
  await advancing(page);
  expect(await audio.evaluate((element) => !element.paused && element.currentTime > 0)).toBe(true);
  expect((await audioState(page))!.time).toBeGreaterThan(before);
  expect(await activeCount(page)).toBe(1);
  await viewport(page, 844);
  await advancing(page);
  expect(saves).toBe(0);
  await audio.dispose();
});

test("rotation, blur dismissal and navigation clean up viewport state", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  const app = page.locator(".editor-app");
  const field = page.locator(".module-event-editor").last().getByLabel("Tên sự kiện", { exact: true });
  await field.focus();
  await viewport(page, 440);
  await expect(app).toHaveAttribute("data-keyboard-open", "");
  await page.setViewportSize({ width: 740, height: 430 });
  await viewport(page, 240);
  await page.evaluate(() => window.dispatchEvent(new Event("orientationchange")));
  await expect(app).toHaveAttribute("data-keyboard-open", "");
  await expect.poll(() => app.evaluate((element) => element.getBoundingClientRect().height)).toBe(240);
  await field.evaluate((element: HTMLInputElement) => element.blur());
  await viewport(page, 430);
  await expect(app).not.toHaveAttribute("data-keyboard-open");
  await expect(page.locator(".editor-toolrail")).toBeVisible();
  const previous = await app.elementHandle();
  await page.getByRole("link", { name: "Về chi tiết mẫu", exact: true }).click();
  await expect(page).toHaveURL(/\/templates\/dear-love$/);
  await viewport(page, 430);
  expect(await previous!.evaluate((element: HTMLElement) => ({
    keyboard: element.hasAttribute("data-keyboard-open"),
    height: element.style.getPropertyValue("--editor-viewport-height"),
    top: element.style.getPropertyValue("--editor-viewport-top"),
  }))).toEqual({ keyboard: false, height: "", top: "" });
  await previous!.dispose();
});
