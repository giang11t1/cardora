import { expect, test, type Frame, type Page } from "@playwright/test";
import { activeCount, mockManagedMusic, observeAudio } from "./wedding-music-fixture";
import { templates } from "../src/lib/catalog";
import { createWeddingDraft, draftRecordKey } from "../src/lib/wedding-drafts";
import { musicLibrary } from "../src/config/music-library";

declare global {
  interface Window {
    lifecycleAudio: HTMLAudioElement[];
    blockLifecyclePlay: boolean;
    lifecyclePlayCalls: number;
  }
}

async function setVisibility(page: Page | Frame, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test.beforeEach(async ({ page }) => {
  await mockManagedMusic(page, musicLibrary.map((track) => track.id));
  await page.addInitScript(observeAudio);
  await page.addInitScript(() => {
    window.lifecycleAudio = [];
    window.blockLifecyclePlay = false;
    window.lifecyclePlayCalls = 0;
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      constructor(src?: string) { super(src); window.lifecycleAudio.push(this); }
      play() {
        window.lifecyclePlayCalls++;
        if (window.blockLifecyclePlay) return Promise.reject(new DOMException("Blocked", "NotAllowedError"));
        return super.play();
      }
    };
  });
});

async function invitationFrame(page: Page) {
  const element = page.locator("iframe:visible").first();
  await expect(element).toBeVisible();
  const frame = await (await element.elementHandle())!.contentFrame();
  if (!frame) throw new Error("Invitation frame did not load");
  await expect(frame.locator(".wedding-music-toggle")).toBeAttached();
  return frame;
}

async function startMusic(frame: Frame) {
  const toggle = frame.locator(".wedding-music-toggle");
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.evaluate((button: HTMLButtonElement) => button.click());
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
}

async function silentRecovery(page: Page) {
  await page.evaluate(() => {
    for (const target of [window, ...Array.from(document.querySelectorAll("iframe"), (frame) => frame.contentWindow).filter((frame): frame is Window => !!frame)]) {
      try {
        const doc = target.document;
        if (doc.readyState !== "complete") continue;
        Object.defineProperty(doc, "hidden", { configurable: true, value: true });
        doc.dispatchEvent(new Event("visibilitychange"));
        Object.defineProperty(doc, "hidden", { configurable: true, value: false });
        doc.dispatchEvent(new Event("visibilitychange"));
        target.dispatchEvent(new Event("focus"));
        target.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
        doc.dispatchEvent(new Event("resume"));
        target.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "opening" }));
      } catch { /* Cross-origin frames cannot own invitation audio. */ }
    }
  });
  await expect.poll(() => activeCount(page)).toBe(0);
}

for (const route of ["/editor/the-eternity", "/templates/dear-love"]) {
  test(`${route}: retained route, tab, Back/Forward and manual-pause recovery`, async ({ page }) => {
    await page.goto(route);
    let frame = await invitationFrame(page);
    await startMusic(frame);
    await expect.poll(() => activeCount(page)).toBe(1);
    await frame.evaluate(() => { window.lifecycleAudio.find((audio) => !audio.paused)!.currentTime = 12; });
    await expect.poll(() => frame.evaluate(() => window.lifecycleAudio.find((audio) => !audio.paused)!.currentTime)).toBeGreaterThanOrEqual(12);
    const source = await frame.evaluate(() => window.lifecycleAudio.find((audio) => !audio.paused)!.currentSrc);
    await setVisibility(frame, true);
    await expect.poll(() => activeCount(page)).toBe(0);
    await setVisibility(frame, false);
    await expect.poll(() => activeCount(page)).toBe(1);
    expect(await frame.evaluate(() => window.lifecycleAudio.find((audio) => !audio.paused)!.currentTime)).toBeGreaterThanOrEqual(12);
    for (let visit = 0; visit < 2; visit++) {
      await page.locator('a[href="/"]:visible').first().click();
      await expect(page).toHaveURL("/");
      await expect.poll(() => activeCount(page)).toBe(0);
      await silentRecovery(page);
      const card = page.locator(".template-card:visible").first();
      await card.hover();
      await expect(card.locator(".template-hover-frame")).toBeAttached();
      await expect.poll(() => activeCount(page)).toBe(0);
      await page.goBack();
      await expect(page).toHaveURL(route);
      frame = await invitationFrame(page);
      await expect.poll(() => activeCount(page)).toBe(1);
      expect(await frame.evaluate(() => window.lifecycleAudio.find((audio) => !audio.paused)!.currentSrc)).toBe(source);
      await page.goForward();
      await expect(page).toHaveURL("/");
      await silentRecovery(page);
      await page.goBack();
      frame = await invitationFrame(page);
      await expect.poll(() => activeCount(page)).toBe(1);
    }
    const owners = await page.evaluate(() => (window as Window & { __hyWeddingAudioOwners?: Set<unknown> }).__hyWeddingAudioOwners?.size ?? 0);
    const listeners = await page.evaluate(() => (window as Window & { __hyMusicRouteListeners?: Set<unknown> }).__hyMusicRouteListeners?.size ?? 0);
    expect(listeners).toBe(owners);
    expect(owners).toBeLessThanOrEqual(page.frames().length);
    await frame.locator(".wedding-music-toggle").evaluate((button: HTMLButtonElement) => button.click());
    await expect.poll(() => activeCount(page)).toBe(0);
    await setVisibility(frame, true);
    await setVisibility(frame, false);
    await frame.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => activeCount(page)).toBe(0);
    await page.locator('a[href="/"]:visible').first().click();
    await expect(page).toHaveURL("/");
    await page.goBack();
    frame = await invitationFrame(page);
    await expect(frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "false");
    await silentRecovery(page);
  });
}

test("switching invitations and Editor to Demo never overlaps retained owners", async ({ page }) => {
  await page.goto("/editor/the-eternity");
  let frame = await invitationFrame(page);
  await startMusic(frame);
  await page.locator('a[href="/"]:visible').first().click();
  await page.locator('a[href="/templates/dear-love"]').first().click();
  frame = await invitationFrame(page);
  await startMusic(frame);
  await expect.poll(() => activeCount(page)).toBe(1);
  await page.getByRole("button", { name: "Dùng mẫu này" }).click();
  frame = await invitationFrame(page);
  await expect.poll(() => activeCount(page)).toBe(1);
  const preview = page.locator(".editor-preview-button:visible");
  await preview.evaluate((link) => link.removeAttribute("target"));
  await preview.click();
  await expect(page).toHaveURL(/\/demo\/dear-love/);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect.poll(() => activeCount(page)).toBe(1);
  await page.getByRole("link", { name: "Chỉnh sửa", exact: true }).click();
  await expect(page).toHaveURL(/\/editor\/(?:dear-love|[0-9a-f-]{36})/);
  await expect.poll(() => activeCount(page)).toBe(1);
});

test("a delayed native play completion cannot restart an inactive retained frame", async ({ page }) => {
  await page.goto("/editor/the-eternity");
  const frame = await invitationFrame(page);
  await startMusic(frame);
  await frame.locator(".wedding-music-toggle").evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => activeCount(page)).toBe(0);
  await frame.evaluate(() => {
    const native = Audio.prototype.play;
    Audio.prototype.play = async function () {
      await native.call(this);
      await new Promise<void>((resolve) => {
        window.addEventListener("test-release-play", () => resolve(), { once: true });
      });
    };
  });
  await frame.locator(".wedding-music-toggle").evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => activeCount(page)).toBe(1);
  await page.locator('a[href="/"]:visible').first().click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => activeCount(page)).toBe(0);
  await frame.evaluate(() => window.dispatchEvent(new Event("test-release-play")));
  await silentRecovery(page);
  await page.waitForTimeout(300);
  expect(await activeCount(page)).toBe(0);
});

test("collection and pricing stay silent with retained invitation frames", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await startMusic(await invitationFrame(page));
  await page.locator('a[href="/"]:visible').first().click();
  for (const route of ["/templates", "/pricing"]) {
    await page.locator(`a[href="${route}"]:visible`).first().click();
    await expect(page).toHaveURL(route);
    await silentRecovery(page);
    if (route === "/templates") {
      const card = page.locator(".template-card:visible").first();
      await card.hover();
      await expect(card.locator(".template-hover-frame")).toBeAttached();
      await expect.poll(() => activeCount(page)).toBe(0);
    }
  }
});

test("replacing an Editor iframe releases its old audio and registration", async ({ page }) => {
  await page.goto("/editor/hy-su");
  const frame = await invitationFrame(page);
  await startMusic(frame);
  const previous = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
  await frame.goto(frame.url());
  await expect.poll(() => previous.evaluate((audio) => ({ paused: audio.paused, src: audio.getAttribute("src") }))).toEqual({ paused: true, src: null });
  await expect.poll(() => activeCount(page)).toBeLessThanOrEqual(1);
});

test("draft identity gates query-only navigation and keeps manual preferences independent", async ({ page }) => {
  const template = templates.find((item) => item.slug === "dear-love")!;
  const drafts = [0, 1].map(() => createWeddingDraft(template, { getItem: () => null, setItem: () => {} }));
  await page.goto("/templates");
  await page.evaluate((records) => {
    for (const { key, record } of records) localStorage.setItem(key, JSON.stringify(record));
  }, drafts.map((record) => ({ key: draftRecordKey(record.id), record })));
  await page.goto(`/editor/${drafts[0].id}`);
  await startMusic(await invitationFrame(page));
  const preview = page.locator(".editor-preview-button:visible");
  await preview.evaluate((link) => link.removeAttribute("target"));
  await preview.click();
  await expect(page).toHaveURL(new RegExp(`draft=${drafts[0].id}`));
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect.poll(() => activeCount(page)).toBe(1);
  await expect(page.locator(".wedding-music-toggle:visible")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".wedding-music-toggle:visible").click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await page.evaluate((id) => history.pushState(null, "", `/demo/dear-love?draft=${id}`), drafts[1].id);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect.poll(() => activeCount(page)).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`draft=${drafts[0].id}`));
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-music-toggle:visible")).toHaveAttribute("aria-pressed", "false");
  await silentRecovery(page);
  await page.goForward();
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect.poll(() => activeCount(page)).toBe(1);
  await page.locator(".demo-toolbar:visible").getByRole("link", { name: "Chỉnh sửa", exact: true }).click();
  await expect(page).toHaveURL(`/editor/${drafts[1].id}`);
  await expect.poll(() => activeCount(page)).toBe(1);
});

test("lifecycle recovery preserves the audio, position, intent and cleanup", async ({ page }) => {
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const toggle = page.locator(".wedding-music-toggle");
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const audio = await page.evaluateHandle(() => window.lifecycleAudio.find((item) => !item.paused)!);
  await audio.evaluate((item) => { item.currentTime = 12; });
  await expect.poll(() => audio.evaluate((item) => item.currentTime)).toBeGreaterThanOrEqual(12);
  const source = await audio.evaluate((item) => item.currentSrc);
  const count = await page.evaluate(() => window.lifecycleAudio.length);
  for (let i = 0; i < 3; i++) {
    await setVisibility(page, true);
    await expect.poll(() => audio.evaluate((item) => item.paused)).toBe(true);
    const time = await audio.evaluate((item) => item.currentTime);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await page.evaluate(() => document.dispatchEvent(new Event("freeze")));
    if (i === 1) await audio.evaluate((item) => { item.currentTime = 0; });
    await setVisibility(page, false);
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      document.dispatchEvent(new Event("resume"));
      window.dispatchEvent(new Event("focus"));
    });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(await audio.evaluate((item) => item.currentTime)).toBeGreaterThanOrEqual(time);
    expect(await audio.evaluate((item) => item.currentSrc)).toBe(source);
    expect(await page.evaluate(() => window.lifecycleAudio.length)).toBe(count);
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => audio.evaluate((item) => item.paused)).toBe(true);
  await setVisibility(page, true);
  await setVisibility(page, false);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(300);
  expect(await audio.evaluate((item) => item.paused)).toBe(true);
  await page.getByRole("link", { name: "Quay lại" }).click();
  await expect.poll(() => audio.evaluate((item) => item.paused)).toBe(true);
  await audio.dispose();
});

test("blocked recovery retries on a gesture and does not create another player", async ({ page }) => {
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const toggle = page.locator(".wedding-music-toggle");
  await expect(toggle).toHaveAttribute("aria-busy", "false");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const audio = await page.evaluateHandle(() => window.lifecycleAudio.find((item) => !item.paused)!);
  await audio.evaluate((item) => { item.currentTime = 15; });
  await expect.poll(() => audio.evaluate((item) => item.currentTime)).toBeGreaterThanOrEqual(15);
  const count = await page.evaluate(() => window.lifecycleAudio.length);
  await setVisibility(page, true);
  await page.evaluate(() => { window.blockLifecyclePlay = true; });
  await setVisibility(page, false);
  await page.evaluate(() => { for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("focus")); });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".hy-music-sr-only")).toContainText("Trình duyệt chặn tự phát");
  expect(await audio.evaluate((item) => item.currentTime)).toBeGreaterThanOrEqual(15);
  await page.evaluate(() => { window.blockLifecyclePlay = false; });
  await page.locator(".wedding-hero").click({ position: { x: 10, y: 10 } });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await audio.evaluate((item) => item.currentTime)).toBeGreaterThanOrEqual(15);
  expect(await page.evaluate(() => window.lifecycleAudio.length)).toBe(count);
  await page.getByRole("link", { name: "Quay lại" }).click();
  await expect.poll(() => audio.evaluate((item) => item.paused)).toBe(true);
  await audio.dispose();
});
