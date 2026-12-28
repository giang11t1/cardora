import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { musicLibrary, templateDefaultMusic } from "../src/config/music-library";
import { activeCount, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

const dearMyLoveTrack = {
  id: "library:26ad3f8c-9221-4f04-becb-b347bd828221", title: "Bài này không để đi diễn", artist: "Anh Tú",
  category: "Vietnamese Wedding", duration: 178.52, coverImage: null, license: "Được phép phân phối",
  attribution: "", availablePlans: ["basic", "premium", "luxury", "demo"], publication: "allowed",
  audioUrl: "/api/music-library/audio?id=library%3A26ad3f8c-9221-4f04-becb-b347bd828221",
};

test.beforeEach(async ({ page }) => {
  await mockManagedMusic(page, ["demo:ngay-chung-doi"]);
  const cc0 = musicLibrary.find((track) => track.id === "demo:ngay-chung-doi")!;
  await page.route("**/api/music-library", (route) => route.fulfill({ json: [
    { ...cc0, audioUrl: `/api/music-library/audio?id=${encodeURIComponent(cc0.id)}` }, dearMyLoveTrack,
  ] }));
});

test("new customer invitations retain template defaults and label restricted tracks", async ({ page }) => {
  for (const template of templates) {
    await page.goto(`/editor/${template.slug}`);
    await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    const settings = page.getByRole("region", { name: "Cài đặt nhạc nền" });
    const track = template.slug === "the-dear-my-love" ? dearMyLoveTrack : musicLibrary.find((item) => item.id === templateDefaultMusic[template.slug])!;
    await expect(settings.getByRole("radio", { name: track.title, exact: true })).toBeChecked();
    const restricted = settings.getByRole("listitem").filter({ has: page.getByRole("radio", { name: "Love Paradise", exact: true }) });
    await expect(restricted).toContainText("Chỉ dùng thử");
    await expect(restricted.getByRole("button", { name: "Nghe thử: Love Paradise" })).toBeDisabled();
  }
});

test("Dear My Love resolves its managed default in demo and editor preview", async ({ page }) => {
  await page.addInitScript(observeAudio);
  await page.goto("/demo/the-dear-my-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await advancing(page);
  await expect.poll(() => page.evaluate(() => window.musicTestAudio?.find((audio) => !audio.paused)?.currentSrc)).toContain(encodeURIComponent(dearMyLoveTrack.id));
  await page.goto("/editor/the-dear-my-love");
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await expect(page.getByRole("radio", { name: dearMyLoveTrack.title, exact: true })).toBeChecked();
  const toggle = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".wedding-music-toggle");
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.evaluate((button: HTMLButtonElement) => button.click());
  await advancing(page);
  await expect.poll(() => page.evaluate(() => window.musicTestAudio?.find((audio) => !audio.paused)?.currentSrc)).toContain(encodeURIComponent(dearMyLoveTrack.id));
});

for (const surface of ["detail", "quick preview"] as const) {
  test(`Dear My Love resolves its managed default in ${surface}`, async ({ page }) => {
    await page.addInitScript(observeAudio);
    if (surface === "detail") await page.goto("/templates/the-dear-my-love");
    else {
      await page.goto("/templates");
      const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu The Dear My Love", exact: true }) });
      await card.getByRole("button", { name: "Xem trước", exact: true }).click();
    }
    const iframe = page.locator(surface === "detail" ? ".detail-live-preview iframe" : ".live-preview-modal iframe");
    await iframe.scrollIntoViewIfNeeded();
    const frame = await (await iframe.elementHandle())!.contentFrame();
    if (!frame) throw new Error("Missing invitation preview");
    const toggle = frame.locator(".wedding-music-toggle");
    await expect(toggle).toHaveAttribute("aria-busy", "false");
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.evaluate((button: HTMLButtonElement) => button.click());
    await advancing(page);
    await expect.poll(() => page.evaluate(() => window.musicTestAudio?.find((audio) => !audio.paused)?.currentSrc)).toContain(encodeURIComponent(dearMyLoveTrack.id));
  });
}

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
