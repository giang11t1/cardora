import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { musicLibrary, templateDefaultMusic } from "../src/config/music-library";
import { activeCount, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

test.beforeEach(async ({ page }) => { await mockManagedMusic(page, ["demo:ngay-chung-doi"]); });

test("new customer invitations retain template defaults and label restricted tracks", async ({ page }) => {
  for (const template of templates) {
    await page.goto(`/editor/${template.slug}`);
    await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    const settings = page.getByRole("region", { name: "Cài đặt nhạc nền" });
    const track = musicLibrary.find((item) => item.id === templateDefaultMusic[template.slug])!;
    await expect(settings.getByRole("radio", { name: track.title, exact: true })).toBeChecked();
    const restricted = settings.getByRole("listitem").filter({ has: page.getByRole("radio", { name: "Love Paradise", exact: true }) });
    await expect(restricted).toContainText("Chỉ dùng thử");
    await expect(restricted.getByRole("button", { name: "Nghe thử: Love Paradise" })).toBeDisabled();
  }
});

test("production keeps unverified recordings private and editor playback works with CC0 audio", async ({ page }) => {
  expect((await page.request.get("/music/demo/love-paradise.mp3")).status()).toBe(404);
  expect((await page.request.get("/music/demo/ngay-chung-doi.wav")).ok()).toBe(true);
  await page.addInitScript(observeAudio);
  await page.goto("/editor/dear-love");
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await page.getByRole("radio", { name: "Ngày chung đôi · Nhạc thử nghiệm", exact: true }).check();
  const toggle = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".wedding-music-toggle");
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.evaluate((button: HTMLButtonElement) => button.click());
  await advancing(page);
  await page.goto("/templates");
  await expect.poll(() => activeCount(page)).toBe(0);
});
