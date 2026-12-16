import { chromium, expect, test } from "@playwright/test";
import { activeCount, advancing, observeAudio } from "./wedding-music-fixture";

// Trace snapshots can grant CDP user activation before the native play request.
test.use({ trace: "off" });

test("native policy rejects initial autoplay once, permits one-tap play, and guest pause is never overridden", async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=document-user-activation-required", "--disable-features=PreloadMediaEngagementData,MediaEngagementBypassAutoplayPolicies"] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const found: string[] = [];
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") found.push(message.text()); });
  await page.addInitScript(observeAudio);
  try {
    // Wait without page evaluations, which can themselves supply CDP activation.
    const rejected = page.waitForEvent("console", (message) => message.text() === "Native media rejected: NotAllowedError");
    await page.goto("http://127.0.0.1:3100/demo/dear-love");
    await rejected;
    const player = page.getByRole("complementary", { name: "Nhạc nền thiệp cưới", exact: true });
    await expect(player.getByRole("status")).toContainText("Trình duyệt chặn tự phát");
    await expect(player.locator("button")).toBeVisible();
    expect(await activeCount(page)).toBe(0);
    const calls = await page.evaluate(() => window.musicTestPlayCalls);
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(calls);
    await player.getByRole("button", { name: "Bật nhạc nền" }).click();
    await advancing(page);
    await player.getByRole("button", { name: "Tắt nhạc nền" }).click();
    await expect.poll(() => activeCount(page)).toBe(0);
    await page.locator("#events").scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    expect(await activeCount(page)).toBe(0);
    expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(calls! + 1);
    expect(found).toEqual([]);
  } finally { await context.close(); await browser.close(); }
});
