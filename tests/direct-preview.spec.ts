import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";

test("homepage quick preview starts directly, scrolls, replays and opens another template", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Xem trước mẫu Dear Love", exact: true }).last().click();
  const modal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  const live = modal.frameLocator("iframe");
  await expect(live.locator(".wedding-hero")).toBeVisible();
  await expect(live.locator(".wedding-opening")).toHaveCount(0);
  await expect(live.getByRole("button", { name: "Mở thiệp cưới" })).toHaveCount(0);
  const child = page.frames().find((frame) => frame.url().includes("embed=true"))!;
  await expect.poll(() => child.evaluate(() => window.scrollY)).toBeGreaterThan(10);
  await modal.locator("iframe").hover();
  await page.mouse.wheel(0, 200);
  await expect(modal.getByRole("button", { name: "Tự cuộn", exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Phát lại từ đầu" }).click();
  await expect.poll(() => child.evaluate(() => window.scrollY)).toBeLessThan(30);
  await expect(live.locator(".wedding-opening")).toHaveCount(0);
  await modal.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await expect(modal).toHaveCount(0);
  expect(child.isDetached()).toBe(true);
  await page.goto("/templates");
  await page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Just Married", exact: true }) }).getByRole("button", { name: "Xem trước", exact: true }).click();
  const nextModal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  const nextLive = nextModal.frameLocator("iframe");
  await expect(nextLive.locator(".journey-hero")).toBeVisible();
  await expect(nextLive.locator(".wedding-opening")).toHaveCount(0);
  const next = page.frames().find((frame) => frame.url().includes("/demo/just-married") && frame.url().includes("embed=true"))!;
  await expect.poll(() => next.evaluate(() => window.scrollY)).toBeGreaterThan(10);
});

test("detail preview plays the invitation directly", async ({ page }) => {
  await page.goto("/templates/just-married");
  const stage = page.getByLabel("Xem trước trực tiếp Just Married");
  const live = stage.frameLocator("iframe");
  await expect(live.locator(".journey-hero")).toBeVisible();
  await expect(live.locator(".wedding-opening")).toHaveCount(0);
  await expect(live.locator(".wedding-ambient")).toBeVisible();
  const child = page.frames().find((frame) => frame.url().includes("cinematic=true"))!;
  await expect.poll(() => child.evaluate(() => window.scrollY), { timeout: 10000 }).toBeGreaterThan(10);
  await expect(stage.getByRole("button", { name: "Tạm dừng", exact: true })).toBeVisible();
  await stage.getByRole("button", { name: "Phát lại từ đầu" }).click();
  await expect.poll(() => child.evaluate(() => window.scrollY)).toBeLessThan(30);
});

for (const template of templates) {
  test(`${template.slug} opens in mobile demo and renders directly in editor`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/demo/${template.slug}`);
    await expect(page.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".wedding-hero")).toBeVisible();
    await expect(page.locator(".hero-background")).toHaveCount(1);
    await expect(page.locator(".wedding-opening")).toHaveCount(0);
    await expect(page.locator("h1:visible")).not.toBeEmpty();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto(`/editor/${template.slug}`);
    const iframe = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
    const live = iframe.contentFrame();
    await expect(live.locator(".wedding-hero")).toBeVisible();
    await expect(live.locator(".wedding-opening")).toHaveCount(0);
    const child = await (await iframe.elementHandle())!.contentFrame();
    expect(await child!.evaluate(() => window.scrollY)).toBe(0);
    await page.waitForTimeout(500);
    expect(await child!.evaluate(() => window.scrollY)).toBe(0);
    if (template.slug === "just-married") {
      await child!.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
      await page.getByRole("button", { name: "Mở lại thiệp từ đầu" }).click();
      await expect.poll(() => child!.evaluate(() => window.scrollY)).toBe(0);
      expect(child!.isDetached()).toBe(false);
    }
  });
}

test("blocked autoplay retries on the first permitted interaction", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.play;
    Object.assign(window, { testBlocked: true, testAttempts: 0 });
    HTMLMediaElement.prototype.play = function () {
      const state = window as typeof window & { testBlocked: boolean; testAttempts: number };
      state.testAttempts++;
      return state.testBlocked ? Promise.reject(new DOMException("Blocked", "NotAllowedError")) : original.call(this);
    };
  });
  await page.goto("/demo/dear-love");
  await expect(page.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-hero")).toBeVisible();
  await expect(page.locator(".hy-music-sr-only")).toContainText("Trình duyệt chặn tự phát");
  const attempts = await page.evaluate(() => (window as typeof window & { testAttempts: number }).testAttempts);
  await page.evaluate(() => { (window as typeof window & { testBlocked: boolean }).testBlocked = false; });
  await page.locator(".wedding-hero").click({ position: { x: 10, y: 10 } });
  await expect.poll(() => page.evaluate(() => (window as typeof window & { testAttempts: number }).testAttempts)).toBeGreaterThan(attempts);
  await expect(page.locator(".wedding-opening")).toHaveCount(0);
});

test("editor preview popup can pause and replay auto-scroll without reloading", async ({ page }) => {
  await page.goto("/editor/just-married");
  const popup = page.waitForEvent("popup");
  await page.locator(".editor-app:visible").getByRole("link", { name: "Xem trước" }).click();
  const preview = await popup;
  await expect(preview.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
  await preview.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(preview.locator(".journey-hero")).toBeVisible();
  await expect(preview.locator(".wedding-opening")).toHaveCount(0);
  const controls = preview.getByRole("group", { name: "Điều khiển bản xem trước" });
  await expect.poll(() => preview.evaluate(() => window.scrollY)).toBeGreaterThan(10);
  await controls.getByRole("button", { name: "Tạm dừng tự cuộn", exact: true }).click();
  const stopped = await preview.evaluate(() => window.scrollY);
  await preview.waitForTimeout(300);
  expect(await preview.evaluate(() => window.scrollY)).toBe(stopped);
  await controls.getByRole("button", { name: "Phát lại từ đầu" }).click();
  await expect.poll(() => preview.evaluate(() => window.scrollY)).toBeLessThan(30);
  await expect(controls.getByRole("button", { name: "Tạm dừng tự cuộn", exact: true })).toBeVisible();
});
