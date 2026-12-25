import { expect, test, type Frame, type Page } from "@playwright/test";
import { bundledMusicTracks, templateDefaultMusic } from "../src/config/music-library";
import { defaultPresentation, presentationKey } from "../src/lib/wedding-document";
import { activeCount, advancing, audioState, observeAudio } from "./wedding-music-fixture";

const templates = [
  { slug: "moonlit-garden", name: "Moonlit Garden", title: "Marry You" },
  { slug: "hy-su", name: "Hỷ Sự", title: "Đám cưới trên đường quê" },
] as const;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(observeAudio);
  await page.route("**/api/music-library", (route) => route.fulfill({ json: [] }));
});

async function verifyPlayback(page: Page, root: Page | Frame, slug: typeof templates[number]["slug"]) {
  const toggle = root.locator(".wedding-music-toggle");
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
  await advancing(page);
  const track = bundledMusicTracks.find((item) => item.id === templateDefaultMusic[slug])!;
  expect(decodeURI((await audioState(page))!.src)).toBe(decodeURI(new URL(track.audioUrl!, page.url()).href));
  expect((await audioState(page))!.duration).toBeCloseTo(track.duration, 0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => activeCount(page)).toBe(0);
  await toggle.click();
  await advancing(page);
}

for (const template of templates) {
  test(`${template.slug}: supplied default plays in Quick Preview and stops on close`, async ({ page }) => {
    await page.goto("/templates");
    const card = page.locator(".template-card:visible").filter({
      has: page.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true }),
    });
    await card.getByRole("button", { name: "Xem trước", exact: true }).click();
    await expect(page.getByRole("button", { name: "Phát lại từ đầu", exact: true })).toBeEnabled();
    const iframe = page.locator(".live-preview-modal iframe");
    await expect(iframe).toBeVisible();
    const frame = await (await iframe.elementHandle())!.contentFrame();
    if (!frame) throw new Error("Missing Quick Preview frame");
    await verifyPlayback(page, frame, template.slug);
    await page.getByRole("button", { name: "Đóng bản xem trước" }).click();
    await expect.poll(() => activeCount(page)).toBe(0);
  });

  test(`${template.slug}: supplied default plays in Detail`, async ({ page }) => {
    await page.goto(`/templates/${template.slug}`);
    const iframe = page.locator(".detail-live-preview iframe");
    await iframe.scrollIntoViewIfNeeded();
    const frame = await (await iframe.elementHandle())!.contentFrame();
    if (!frame) throw new Error("Missing Detail frame");
    await verifyPlayback(page, frame, template.slug);
  });

  test(`${template.slug}: supplied default plays after Demo opening`, async ({ page }) => {
    await page.goto(`/demo/${template.slug}`);
    expect(await activeCount(page)).toBe(0);
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    await expect(page.locator(".wedding-opening")).toHaveCount(0);
    await verifyPlayback(page, page, template.slug);
  });

  test(`${template.slug}: Editor selects the default and preserves changing or disabling music`, async ({ page }) => {
    await page.goto(`/editor/${template.slug}`);
    await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    const panel = page.getByRole("region", { name: "Cài đặt nhạc nền" });
    await expect(panel.getByRole("radio", { name: template.title, exact: true })).toBeChecked();
    await expect(panel.locator(".hy-music-current").getByRole("button", { name: `Nghe thử: ${template.title}`, exact: true })).toBeEnabled();
    const alternate = templates.find((item) => item.slug !== template.slug)!;
    await panel.getByRole("radio", { name: alternate.title, exact: true }).check();
    await panel.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" }).uncheck();
    await expect.poll(() => page.evaluate((key) => {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved).music : null;
    }, presentationKey(template.slug))).toMatchObject({ enabled: false, trackId: templateDefaultMusic[alternate.slug] });
    await page.reload();
    await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    await expect(panel.getByRole("radio", { name: alternate.title, exact: true })).toBeChecked();
    await expect(panel.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" })).not.toBeChecked();
  });

  test(`${template.slug}: saved custom music is never replaced with the new default`, async ({ page }) => {
    const presentation = defaultPresentation(template.slug);
    await page.addInitScript(({ key, presentation }) => {
      localStorage.setItem(key, JSON.stringify(presentation));
    }, { key: presentationKey(template.slug), presentation: {
      ...presentation, music: { ...presentation.music, enabled: false, trackId: "local:customer-track", volume: .35, start: "manual" },
    } });
    await page.goto(`/editor/${template.slug}`);
    await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    const panel = page.getByRole("region", { name: "Cài đặt nhạc nền" });
    await expect(panel.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" })).not.toBeChecked();
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).music, presentationKey(template.slug)))
      .toMatchObject({ enabled: false, trackId: "local:customer-track", volume: .35, start: "manual" });
    await expect(panel.getByRole("radio", { name: template.title, exact: true })).not.toBeChecked();
  });
}
