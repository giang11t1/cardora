import { expect, test, type Locator } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { musicLibrary } from "../src/config/music-library";
import { mockManagedMusic } from "./wedding-music-fixture";

async function expectIcon(toggle: Locator, playing: boolean) {
  await expect(toggle).toHaveAttribute("aria-pressed", String(playing));
  await expect(toggle.locator(".wedding-music-disc")).toHaveCSS("animation-name", playing ? "hy-music-turn" : "none");
  await expect.poll(() => toggle.evaluate((button) => getComputedStyle(button, "::after").content)).toBe(playing ? "none" : '""');
  if (!playing) {
    await expect.poll(() => toggle.evaluate((button) => {
      const style = getComputedStyle(button, "::after");
      return [style.width, style.height, style.backgroundColor, style.transform];
    })).toEqual(["26px", "2px", "rgb(255, 255, 255)", "matrix(0.707107, -0.707107, 0.707107, 0.707107, 0, 0)"]);
  }
}

for (const [index, template] of templates.entries()) {
  test(`${template.slug} music icon follows actual playback`, async ({ page }) => {
    await page.setViewportSize({ width: index % 2 ? 1440 : 390, height: 900 });
    await mockManagedMusic(page, musicLibrary.map((track) => track.id));
    await page.goto(`/demo/${template.slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const toggle = page.locator(".wedding-music-toggle");
    await expect(toggle).toHaveAttribute("aria-busy", "false");
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
    await expectIcon(toggle, true);
    await toggle.click();
    await expectIcon(toggle, false);
    await toggle.click();
    await expectIcon(toggle, true);
  });
}

test("blocked playback and media errors leave the icon muted", async ({ page }) => {
  await mockManagedMusic(page, musicLibrary.map((track) => track.id));
  await page.addInitScript(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    const NativeAudio = window.Audio;
    const audio: HTMLAudioElement[] = [];
    Reflect.set(window, "testToggleAudio", audio);
    window.Audio = class extends NativeAudio {
      constructor(src?: string) { super(src); audio.push(this); }
    };
    let blocked = true;
    HTMLMediaElement.prototype.play = function () {
      if (blocked) {
        blocked = false;
        return Promise.reject(new DOMException("Autoplay denied", "NotAllowedError"));
      }
      return nativePlay.call(this);
    };
  });
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const toggle = page.locator(".wedding-music-toggle");
  await expect(page.locator(".hy-music-sr-only")).toContainText("Trình duyệt chặn tự phát");
  await expectIcon(toggle, false);
  await toggle.click();
  await expectIcon(toggle, true);
  await page.evaluate(() => {
    const audio = (Reflect.get(window, "testToggleAudio") as HTMLAudioElement[]).find((item) => !item.paused)!;
    audio.pause();
    audio.dispatchEvent(new Event("error"));
  });
  await expect(page.locator(".hy-music-sr-only")).toContainText("Không phát được bản nhạc");
  await expectIcon(toggle, false);
  await page.goto("/templates/dear-love");
  const detail = page.frameLocator(".detail-live-preview iframe").locator(".wedding-music-toggle");
  await expectIcon(detail, false);
});
