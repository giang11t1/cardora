import { expect, test, type Frame, type Page } from "@playwright/test";
import { templateDefaultMusic } from "../src/config/music-library";
import { defaultReunionContent, reunionDraftKey } from "../src/lib/reunion-content";
import { defaultMusicSettings } from "../src/lib/wedding-audio";
import { reunionEnabled } from "../src/lib/catalog";
import { activeCount, advancing, audioState, observeAudio } from "./wedding-music-fixture";

const trackId = templateDefaultMusic["the-reunion"];
const draftId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test.skip(!reunionEnabled, "Reunion discovery is gated outside local development.");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(observeAudio);
});

async function verifyTrack(page: Page, root: Page | Frame) {
  const toggle = root.locator(".wedding-music-toggle");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
  await advancing(page);
  expect(new URL((await audioState(page))!.src).searchParams.get("id")).toBe(trackId);
  expect((await audioState(page))!.duration).toBeCloseTo(342.8, 0);
}

test("Reunion demo starts immediately when allowed and preserves guest pause after Maps return", async ({ page }) => {
  await page.goto("/demo/the-reunion");
  await advancing(page);
  await verifyTrack(page, page);
  const before = (await audioState(page))!.time;
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    window.dispatchEvent(new Event("focus"));
  });
  await advancing(page);
  expect((await audioState(page))!.time).toBeGreaterThan(before);
  await page.locator(".wedding-music-toggle").click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "false");
  expect(await activeCount(page)).toBe(0);
  await page.locator(".wedding-music-toggle").click();
  await advancing(page);
  await page.goto("/templates/reunion");
  await expect.poll(() => activeCount(page)).toBe(0);
});

test("Reunion mobile music controls recover on foreground return", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo/the-reunion");
  await verifyTrack(page, page);
  const toggle = page.locator(".wedding-music-toggle");
  const bounds = await toggle.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await page.evaluate(() => document.dispatchEvent(new Event("freeze")));
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.evaluate(() => document.dispatchEvent(new Event("resume")));
  await advancing(page);
  await toggle.click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await toggle.click();
  await advancing(page);
});

test("Reunion recovers from blocked autoplay on opening without replacing its track", async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.Audio.prototype.play;
    let blocked = true;
    document.addEventListener("click", () => { blocked = false; }, { capture: true });
    window.Audio.prototype.play = function () {
      return blocked ? Promise.reject(new DOMException("Autoplay blocked", "NotAllowedError")) : original.call(this);
    };
  });
  await page.goto("/demo/the-reunion");
  await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-busy", "false");
  await expect.poll(() => page.evaluate(() => window.musicTestAudio?.some((audio) => !!audio.src))).toBe(true);
  expect(await activeCount(page)).toBe(0);
  await page.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
  await verifyTrack(page, page);
});

for (const collection of ["/templates", "/templates/reunion"]) {
  test(`Reunion Quick Preview plays in ${collection} and stops on close`, async ({ page }) => {
    await page.goto(collection);
    const card = page.locator(".template-card:visible").filter({
      has: page.getByRole("link", { name: "Xem chi tiết mẫu The Reunion", exact: true }),
    });
    await card.getByRole("button", { name: "Xem trước", exact: true }).click();
    const iframe = page.locator(".live-preview-modal[open] iframe");
    await expect(iframe).toBeVisible();
    const frame = await (await iframe.elementHandle())!.contentFrame();
    if (!frame) throw new Error("Missing Reunion Quick Preview frame");
    await verifyTrack(page, frame);
    await page.getByRole("button", { name: "Đóng bản xem trước" }).click();
    await expect.poll(() => activeCount(page)).toBe(0);
  });
}

test("Reunion detail preview exposes shared music controls", async ({ page }) => {
  await page.goto("/templates/the-reunion");
  const iframe = page.locator(".detail-live-preview:visible iframe");
  await iframe.scrollIntoViewIfNeeded();
  const frame = await (await iframe.elementHandle())!.contentFrame();
  if (!frame) throw new Error("Missing Reunion Detail frame");
  await verifyTrack(page, frame);
  await frame.locator(".wedding-music-toggle").click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await frame.locator(".wedding-music-toggle").click();
  await advancing(page);
});

test("Reunion editor selects the managed default and persists a custom disabled choice", async ({ page }) => {
  await page.goto("/templates/the-reunion");
  await page.getByRole("button", { name: "Dùng mẫu này", exact: true }).click();
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Âm nhạc", exact: true }).click();
  const panel = page.getByRole("region", { name: "Cài đặt nhạc nền" });
  await expect(panel.getByRole("radio", { name: "Bạn ơi về họp lớp", exact: true })).toBeChecked();
  await expect(panel.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" })).toBeChecked();
  const iframe = page.locator(".editor-preview-frame iframe");
  const frame = await (await iframe.elementHandle())!.contentFrame();
  if (!frame) throw new Error("Missing Reunion editor preview");
  await verifyTrack(page, frame);
  await panel.getByRole("radio", { name: "Ngày chung đôi · Nhạc thử nghiệm", exact: true }).check();
  await panel.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" }).uncheck();
  await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").music, reunionDraftKey(id)))
    .toMatchObject({ enabled: false, trackId: "demo:ngay-chung-doi" });
  await page.reload();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await expect(panel.getByRole("radio", { name: "Ngày chung đôi · Nhạc thử nghiệm", exact: true })).toBeChecked();
  await expect(panel.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" })).not.toBeChecked();
  await expect.poll(() => activeCount(page)).toBe(0);
});

for (const legacy of [true, false]) {
  test(`Reunion preserves ${legacy ? "legacy silent" : "saved manual custom"} drafts`, async ({ page }) => {
    await page.addInitScript(({ key, record }) => localStorage.setItem(key, JSON.stringify(record)), {
      key: reunionDraftKey(draftId), record: {
        version: 1, id: draftId, templateSlug: "the-reunion", title: "Họp lớp", content: defaultReunionContent(), themeVariant: "original",
        ...(!legacy ? { music: { ...defaultMusicSettings, enabled: true, trackId: "demo:ngay-chung-doi", start: "manual" } } : {}),
      },
    });
    await page.goto(`/demo/the-reunion?draft=${draftId}`);
    await page.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
    await expect(page.locator(".reunion-opening")).toHaveCount(0);
    expect(await activeCount(page)).toBe(0);
    if (!legacy) {
      await page.locator(".wedding-music-toggle").click();
      await advancing(page);
      expect(new URL((await audioState(page))!.src).searchParams.get("id")).toBe("demo:ngay-chung-doi");
    } else await expect(page.locator(".wedding-music-toggle")).toHaveCount(0);
  });
}

test("Reunion reports an unavailable managed track rather than playing an unofficial fallback", async ({ page }) => {
  await page.route("**/api/music-library", (route) => route.fulfill({ json: [] }));
  await page.goto("/demo/the-reunion");
  await expect(page.locator(".wedding-music [role=status]")).toContainText("Bản nhạc này hiện không khả dụng");
  expect(await activeCount(page)).toBe(0);
});
