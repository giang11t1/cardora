import { expect, test, type Frame, type Locator, type Page } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";
import { pngFixture } from "./image-upload-fixtures";

const widths = [320, 375, 390, 430, 768, 1024, 1440];
const frameSelector = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible';

async function editorFrame(page: Page) {
  const element = page.locator(frameSelector);
  await expect(element).toBeVisible();
  const frame = await (await element.elementHandle())!.contentFrame();
  if (!frame) throw new Error("Missing Moonlit editor frame");
  await expect(frame.locator(".moonlit-finale")).toBeAttached();
  await expect.poll(() => frame.locator(".invitation-theme").evaluate((node) =>
    Number.parseFloat(node.style.getPropertyValue("--editor-viewport-height")))).toBeGreaterThan(0);
  return frame;
}

async function scrollTo(page: Page, target: Locator) {
  const bounds = await target.evaluate((node) => ({ top: node.getBoundingClientRect().top, height: node.getBoundingClientRect().height }));
  await page.locator(".editor-canvas-scroll:visible").evaluate((canvas, bounds) => {
    const iframe = canvas.querySelector("iframe")!;
    const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
    canvas.scrollTop += iframe.getBoundingClientRect().top + bounds.top * scale - canvas.getBoundingClientRect().top;
  }, bounds);
}

async function assertEntireInvitation(page: Page, frame: Frame) {
  const finale = frame.locator(".moonlit-finale");
  const canvas = page.locator(".editor-canvas-scroll:visible");
  const documentHeight = () => frame.evaluate(() => document.body.getBoundingClientRect().height);
  await expect.poll(async () => finale.evaluate((node) => node.getBoundingClientRect().height)).toBeLessThanOrEqual(720);
  const height = await documentHeight();
  expect(height).toBeLessThan(20000);
  await page.waitForTimeout(400);
  expect(Math.abs(await documentHeight() - height)).toBeLessThan(5);
  for (const section of await frame.locator(".moonlit-editorial section").all()) {
    await scrollTo(page, section);
    await expect.poll(() => section.evaluate((node) => {
      for (let element: Element | null = node; element; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (Number(style.opacity) < .95 || style.visibility === "hidden" || style.display === "none") return false;
      }
      return true;
    })).toBe(true);
    expect(await section.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return rect.height > 0 && rect.width > 0 && rect.left >= -1 && rect.right <= innerWidth + 1;
    })).toBe(true);
    for (const image of await section.locator("img").all()) {
      await scrollTo(page, image);
      await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
      expect(await image.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(0);
    }
  }
  await canvas.evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await expect.poll(() => finale.locator("h2").evaluate((node) => {
    const iframe = window.frameElement!;
    const canvas = iframe.closest(".editor-canvas-scroll")!;
    const scale = iframe.getBoundingClientRect().width / iframe.clientWidth;
    const top = iframe.getBoundingClientRect().top + node.getBoundingClientRect().top * scale;
    const bounds = canvas.getBoundingClientRect();
    return top >= bounds.top && top < bounds.bottom;
  })).toBe(true);
  expect(await frame.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await frame.evaluate(() => innerWidth));
}

for (const width of widths) {
  for (const mode of ["Điện thoại", "Máy tính"]) {
    test(`entire Moonlit editor fits ${width}px in ${mode} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/editor/moonlit-garden");
      await page.getByRole("button", { name: mode, exact: true }).click();
      const frame = await editorFrame(page);
      await assertEntireInvitation(page, frame);
      const marker = await frame.evaluate(() => {
        const node = document.querySelector(".moonlit-finale")!;
        Reflect.set(window, "moonlitFinale", node);
        return node.getBoundingClientRect().height;
      });
      await page.getByRole("button", { name: "Hình ảnh", exact: true }).click();
      await page.getByRole("button", { name: "Thông tin", exact: true }).click();
      expect(await frame.evaluate(() => Reflect.get(window, "moonlitFinale") === document.querySelector(".moonlit-finale"))).toBe(true);
      expect(Math.abs(await frame.locator(".moonlit-finale").evaluate((node) => node.getBoundingClientRect().height) - marker)).toBeLessThan(120);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(errors).toEqual([]);
      if (width === 390 || width === 1440) {
        await scrollTo(page, frame.locator(".moonlit-finale"));
        await page.screenshot({ path: test.info().outputPath(`moonlit-lower-${mode}.png`) });
      }
    });
  }
}

for (const entrance of [true, false]) {
  for (const falling of [true, false]) {
    test(`saved Moonlit draft and uploaded photos with entrance=${entrance}, falling=${falling}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto("/editor/moonlit-garden");
      const wedding = weddingForTemplate(getTemplate("moonlit-garden")!);
      const presentation = defaultPresentation("moonlit-garden");
      const portrait = "local-image:11111111-1111-4111-8111-111111111111";
      const landscape = "local-image:22222222-2222-4222-8222-222222222222";
      await page.evaluate(async ({ wedding, presentation, entrance, falling, portrait, landscape, portraitBytes, landscapeBytes }) => {
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("hy-wedding-images", 1);
          request.onupgradeneeded = () => request.result.createObjectStore("images");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction("images", "readwrite");
          const store = transaction.objectStore("images");
          store.put({ data: new Uint8Array(portraitBytes).buffer, type: "image/png" }, portrait);
          store.put({ data: new Uint8Array(landscapeBytes).buffer, type: "image/png" }, landscape);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
        });
        database.close();
        localStorage.setItem("hy:draft:moonlit-garden", JSON.stringify(wedding));
        localStorage.setItem("hy:presentation:moonlit-garden:v1", JSON.stringify({
          ...presentation,
          effects: { ...presentation.effects, scroll: entrance, falling: { enabled: falling, preset: "stars", density: "low", speed: "slow", size: .7, opacity: .55, loop: true } },
          sections: { closing: { preset: "clip-reveal", enabled: entrance }, story: { preset: "fade-up", enabled: entrance } },
          imageTransforms: { hero: { scale: 1.2, positionX: .1, positionY: -.1, fit: "cover", source: portrait } },
        }));
        localStorage.setItem("hy:invitation-images:moonlit-garden:v1", JSON.stringify({ hero: portrait, groom: landscape, "story-0": landscape }));
      }, { wedding: { ...createInitialDraft(wedding), groomName: "Trần Thiên Phúc", brideName: "Nguyễn Ánh Dương" }, presentation, entrance, falling, portrait, landscape,
        portraitBytes: Array.from(pngFixture(80, 120, true)), landscapeBytes: Array.from(pngFixture(160, 80, true)) });
      await page.reload();
      const frame = await editorFrame(page);
      await expect(frame.locator('[data-text-id="hero.groom"]')).toHaveText("Trần Thiên Phúc");
      await assertEntireInvitation(page, frame);
      const image = frame.locator(".moonlit-finale img");
      await expect(image).toHaveAttribute("src", /^blob:/);
      await expect.poll(() => image.evaluate((node) => node.style.getPropertyPriority("width"))).toBe("important");
      expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth / node.naturalHeight)).toBeCloseTo(2 / 3);
      expect(await frame.locator('[data-invitation-image-id="groom"] img').evaluate((node: HTMLImageElement) => node.naturalWidth / node.naturalHeight)).toBe(2);
      expect(await frame.locator(".moonlit-finale").evaluate((node) => getComputedStyle(node, "::after").pointerEvents)).toBe("none");
      await expect(frame.locator('[data-effect-section="closing"] > .wedding-animated')).toHaveAttribute("data-animation", "clip-reveal");
      expect(await frame.locator(".wedding-ambient").count()).toBe(falling ? 1 : 0);
    });
  }
}

test("missing saved Moonlit photo displays an explicit fallback without a giant closing section", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addInitScript(() => localStorage.setItem("hy:invitation-images:moonlit-garden:v1",
    JSON.stringify({ hero: "local-image:33333333-3333-4333-8333-333333333333" })));
  await page.goto("/editor/moonlit-garden");
  const frame = await editorFrame(page);
  await expect(frame.locator(".moonlit-finale .photo-fallback")).toContainText("Ảnh không còn trên thiết bị này");
  expect(await frame.locator(".moonlit-finale").evaluate((node) => node.getBoundingClientRect().height)).toBeLessThanOrEqual(720);
  await scrollTo(page, frame.locator(".moonlit-finale"));
  await expect(frame.locator(".moonlit-finale h2")).toBeVisible();
});
