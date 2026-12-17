import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { activeCount, advancing, audioState, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

test.use({ trace: "off" });
test.beforeEach(async ({ page }) => { await mockManagedMusic(page, ["demo:ngay-chung-doi"]); });

for (const slug of ["dinh-quan-ngoc-anh", "minh-hang-thanh-hoa"]) {
  test(`published ${slug}: saved settings and restricted tracks`, async ({ page }) => {
    test.skip(process.env.CARDORA_TEST_PUBLISHED_INVITATION !== "yes", "Requires the existing published invitation.");
    await page.addInitScript(observeAudio);
    await page.goto(`/w/${slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const saved = await page.evaluate(() => Object.entries(localStorage)
      .filter(([key]) => key.startsWith("hy:presentation:"))
      .map(([, value]) => JSON.parse(value).music).at(-1));
    expect(saved).toBeTruthy();
    console.log(`${slug}: enabled=${saved.enabled}, start=${saved.start}, track=${saved.trackId}`);
    if (saved.enabled && saved.trackId === "demo:love-paradise") {
      await expect(page.locator(".wedding-music-toggle")).toBeVisible();
      await expect(page.locator(".wedding-music [role=status]")).toContainText("không khả dụng");
      expect(await activeCount(page)).toBe(0);
    }
  });
}

test("an existing published selection plays when its library ID becomes active", async ({ page }) => {
  test.skip(process.env.CARDORA_TEST_PUBLISHED_INVITATION !== "yes", "Requires an existing published invitation.");
  await mockManagedMusic(page, ["demo:love-paradise"]);
  await page.addInitScript(observeAudio);
  await page.goto("/w/dinh-quan-ngoc-anh");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await advancing(page);
  expect((await audioState(page))!.src).toContain(encodeURIComponent("demo:love-paradise"));
  const savedTrack = await page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.startsWith("hy:presentation:"))
    .map(([, value]) => JSON.parse(value).music.trackId).at(-1));
  expect(savedTrack).toBe("demo:love-paradise");
});

for (const kind of ["library", "uploaded"] as const) {
  test(`anonymous published ${kind} audio advances and respects pause, visibility and navigation`, async ({ page }) => {
    test.skip(process.env.CARDORA_TEST_PUBLISHED_INVITATION !== "yes", "Requires an existing published invitation as a read-only fixture.");
    const path = "12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc.wav";
    const asset = `/api/public-invitation-asset?path=${encodeURIComponent(path)}`;
    if (kind === "uploaded") {
      const wav = await readFile("public/music/demo/ngay-chung-doi.wav");
      await page.route("**/api/public-invitation-asset?*", (route) =>
        route.fulfill({ status: 200, contentType: "audio/wav", body: wav }));
    }

    await page.addInitScript(observeAudio);
    await page.addInitScript(({ trackId }) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("hy:presentation:")) {
          const presentation = JSON.parse(value);
          presentation.music = { ...presentation.music, enabled: true, trackId, start: "automatic", volume: 0.6, loop: true };
          value = JSON.stringify(presentation);
        }
        set.call(this, key, value);
      };
    }, { trackId: kind === "library" ? "demo:ngay-chung-doi" : asset });
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await page.goto("/w/dinh-quan-ngoc-anh");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await advancing(page);
    expect((await audioState(page))!.src).toContain(kind === "library" ? "/api/music-library/audio?id=" : asset);
    await expect.poll(async () => Math.round(((await audioState(page))?.volume ?? 0) * 10)).toBe(6);
    expect((await audioState(page))!.loop).toBe(true);
    const toggle = page.locator(".wedding-music-toggle");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => activeCount(page)).toBe(0);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await advancing(page);
    await toggle.click();
    await expect.poll(() => activeCount(page)).toBe(0);
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await page.waitForTimeout(300);
    expect(await activeCount(page)).toBe(0);
    await toggle.click();
    await advancing(page);
    await page.evaluate(() => history.pushState(null, "", "/templates"));
    await expect.poll(() => activeCount(page)).toBe(0);
    expect(failures).toEqual([]);
  });
}

for (const mode of ["automatic", "manual"] as const) {
  test(`published ${mode} playback starts with a sound-button gesture when needed`, async ({ page }) => {
    test.skip(process.env.CARDORA_TEST_PUBLISHED_INVITATION !== "yes", "Requires an existing published invitation as a read-only fixture.");
    await page.addInitScript(observeAudio);
    await page.addInitScript((start) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("hy:presentation:")) {
          const presentation = JSON.parse(value);
          presentation.music = { ...presentation.music, enabled: true, trackId: "demo:ngay-chung-doi", start, volume: 1, loop: false };
          value = JSON.stringify(presentation);
        }
        set.call(this, key, value);
      };
      if (start === "automatic") {
        const play = HTMLMediaElement.prototype.play;
        let blocked = false;
        HTMLMediaElement.prototype.play = function () {
          if (!blocked) {
            blocked = true;
            return Promise.reject(new DOMException("Autoplay denied", "NotAllowedError"));
          }
          return play.call(this);
        };
      }
    }, mode);
    await page.goto("/w/dinh-quan-ngoc-anh");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const toggle = page.locator(".wedding-music-toggle");
    await expect(toggle).toBeVisible();
    if (mode === "automatic") await expect(page.locator(".wedding-music [role=status]")).toContainText("Trình duyệt chặn tự phát");
    expect(await activeCount(page)).toBe(0);
    await toggle.click();
    await advancing(page);
    expect((await audioState(page))!.loop).toBe(false);
  });
}
