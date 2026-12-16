import { expect, test, type Page } from "@playwright/test";

async function measure(page: Page) {
  return page.locator(".editor-app:visible").evaluate((app) => {
    const scroll = app.querySelector<HTMLElement>(".editor-canvas-scroll")!;
    const frame = app.querySelector<HTMLElement>(".editor-preview-frame")!;
    const iframe = frame.querySelector("iframe")!;
    const s = scroll.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    return {
      width: f.width,
      layoutWidth: iframe.offsetWidth,
      innerWidth: iframe.contentWindow?.innerWidth ?? 0,
      top: f.top - s.top + scroll.scrollTop,
      leftGap: f.left - s.left,
      rightGap: s.left + scroll.clientWidth - f.right,
      height: f.height,
      scrollable: scroll.scrollHeight > scroll.clientHeight,
      label: app.querySelector('[aria-label="Đặt lại thu phóng"]')?.textContent,
    };
  });
}

async function openEditor(page: Page, path = "/editor/the-eternity") {
  await page.goto(path);
  const frame = page.locator(".editor-app:visible .editor-preview-frame iframe");
  await expect(frame).toBeVisible();
  await expect.poll(async () => (await measure(page)).height).toBeGreaterThan(2000);
}

for (const slug of ["the-eternity", "dear-love"]) {
  test(`${slug}: 100% shows the 390px mobile viewport at 460px, centered, 50px from the top`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openEditor(page, `/editor/${slug}`);
    const box = await measure(page);
    expect(box.width).toBeCloseTo(460, 0);
    expect(box.layoutWidth).toBe(390);
    expect(box.innerWidth).toBe(390);
    expect(box.top).toBeCloseTo(50, 0);
    expect(Math.abs(box.leftGap - box.rightGap)).toBeLessThanOrEqual(1);
    expect(box.scrollable).toBe(true);
    expect(box.label).toBe("100%");
  });
}

test("zoom controls work relative to the 460px default", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const controls = page.getByRole("group", { name: "Thu phóng bản xem trước" });
  await controls.getByRole("button", { name: "Thu nhỏ" }).click();
  await expect.poll(async () => (await measure(page)).width).toBeCloseTo(345, 0);
  expect((await measure(page)).label).toBe("75%");
  await controls.getByRole("button", { name: "Đặt lại thu phóng" }).click();
  await expect.poll(async () => (await measure(page)).width).toBeCloseTo(460, 0);
  await controls.getByRole("button", { name: "Phóng to" }).click();
  const zoomed = await measure(page);
  const available = await page.locator(".editor-app:visible .editor-canvas-scroll").evaluate((element) => element.clientWidth - 40);
  expect(zoomed.width).toBeCloseTo(Math.min(575, available), 0);
  await controls.getByRole("button", { name: "Vừa màn hình" }).click();
  const fitted = await measure(page);
  expect(fitted.width).toBeLessThanOrEqual(available + 1);
  expect(fitted.width).toBeGreaterThan(available - 6);
  expect(fitted.layoutWidth).toBe(390);
  expect(Math.abs(fitted.leftGap - fitted.rightGap)).toBeLessThanOrEqual(1);
});

for (const viewport of [{ width: 1024, height: 768 }, { width: 820, height: 1180 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test(`frame fits the workspace at ${viewport.width}px and keeps the mobile viewport`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openEditor(page);
    const box = await measure(page);
    expect(box.layoutWidth).toBe(390);
    expect(box.width).toBeLessThanOrEqual(460.5);
    expect(box.leftGap).toBeGreaterThanOrEqual(-0.5);
    expect(box.rightGap).toBeGreaterThanOrEqual(-0.5);
    expect(Math.abs(box.leftGap - box.rightGap)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("direct text editing still targets the scaled frame", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page, "/editor/just-married");
  await page.locator(".editor-app:visible").getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa" }).click();
  const frame = page.locator(".editor-app:visible .editor-preview-frame iframe").contentFrame();
  const groom = frame.locator('[data-hero-field="groomName"]').first();
  await groom.dblclick();
  await expect(groom).toHaveAttribute("contenteditable", "plaintext-only");
  await page.keyboard.press("Escape");
});
