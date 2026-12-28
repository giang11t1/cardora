import { expect, test } from "@playwright/test";
import { defaultPresentation } from "../src/lib/wedding-document";

const frame = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible';
const slot = '[data-invitation-image-id="closing-background"]';

for (const slug of ["moonlit-garden", "the-eternity", "the-vow"]) {
  for (const width of slug === "moonlit-garden" ? [390, 1440] : [1440]) {
    test(`${slug}: closing background is independently selectable at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/editor/${slug}`);
      const preview = page.frameLocator(frame);
      const photo = preview.locator(slot);
      await expect(preview.locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
      await expect(photo.locator("img")).toBeAttached();
      await page.locator(".editor-canvas-scroll:visible").evaluate((canvas) => {
        const iframe = canvas.querySelector("iframe")!;
        const photo = iframe.contentDocument!.querySelector('[data-invitation-image-id="closing-background"]')!;
        const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
        canvas.scrollTop += iframe.getBoundingClientRect().top + photo.getBoundingClientRect().top * scale - canvas.getBoundingClientRect().top - 80;
      });
      await photo.click({ position: { x: 15, y: 30 } });
      await expect(photo).toHaveAttribute("data-editor-selected", "true");
      await expect(preview.getByRole("button", { name: "Đổi ảnh", exact: true })).toBeVisible();
      await expect(preview.getByRole("button", { name: "Căn chỉnh ảnh", exact: true })).toBeVisible();
      if (width > 1000) await expect(page.getByText("Lời cảm ơn · Ảnh nền", { exact: false })).toBeVisible();
      const chooser = page.waitForEvent("filechooser");
      await preview.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
      await (await chooser).setFiles("public/images/couple.jpg");
      await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
      const images = () => page.evaluate((id) => JSON.parse(localStorage.getItem(`hy:invitation-images:${id}:v1`)!), slug);
      const saved = await images();
      expect(Object.keys(saved)).toEqual(["closing-background"]);
      await preview.getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
      const adjustment = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
      await adjustment.getByRole("slider", { name: "Thu phóng ảnh" }).fill("180");
      const crop = adjustment.locator(".image-adjustment-frame");
      const rect = (await crop.boundingBox())!;
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      await page.mouse.move(rect.x + rect.width / 2 + 25, rect.y + rect.height / 2 + 20, { steps: 5 });
      await page.mouse.up();
      await adjustment.getByRole("button", { name: "Hoàn tất" }).click();
      const transform = () => page.evaluate((id) => JSON.parse(localStorage.getItem(`hy:presentation:${id}:v1`)!).imageTransforms["closing-background"], slug);
      await expect.poll(async () => (await transform())?.scale).toBe(1.8);
      expect(Math.abs((await transform()).positionX) + Math.abs((await transform()).positionY)).toBeGreaterThan(0);
      await page.reload();
      await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
      expect(await images()).toEqual(saved);
      await expect.poll(() => photo.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
      if (slug === "moonlit-garden") {
        const demo = await page.context().newPage();
        await demo.emulateMedia({ reducedMotion: "reduce" });
        await demo.goto(`/demo/${slug}?autoPreview=true`);
        await demo.getByRole("button", { name: "Mở thiệp cưới" }).click();
        await expect(demo.locator(`${slot} img`)).toHaveAttribute("src", /^blob:/);
        await expect.poll(() => demo.locator(`${slot} img`).evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
        await expect(demo.locator("#editor-image-toolbar")).toHaveCount(0);
        await demo.close();
      }
      await page.locator(".editor-canvas-scroll:visible").evaluate((canvas) => {
        const iframe = canvas.querySelector("iframe")!;
        const title = iframe.contentDocument!.querySelector('[data-text-id="closing.heading"]')!;
        const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
        canvas.scrollTop += iframe.getBoundingClientRect().top + title.getBoundingClientRect().top * scale - canvas.getBoundingClientRect().top - 150;
      });

      await preview.locator('[data-text-id="closing.heading"]').click();
      await expect(preview.locator('[data-text-id="closing.heading"]')).toHaveAttribute("data-text-selected", "true");
    });
  }
}

test("Moonlit closing image supports mobile tap and direct pinch adjustment", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:3100/editor/moonlit-garden");
  const photo = page.frameLocator(frame).locator(slot);
  await expect(page.frameLocator(frame).locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
  await expect.poll(() => photo.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.locator(".editor-canvas-scroll:visible").evaluate((canvas) => {
    const iframe = canvas.querySelector("iframe")!;
    const photo = iframe.contentDocument!.querySelector('[data-invitation-image-id="closing-background"]')!;
    const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
    canvas.scrollTop += iframe.getBoundingClientRect().top + photo.getBoundingClientRect().top * scale - canvas.getBoundingClientRect().top - 80;
  });
  await photo.tap({ position: { x: 15, y: 30 } });
  await expect(photo).toHaveAttribute("data-editor-selected", "true");
  await photo.evaluate((target) => {
    const rect = target.getBoundingClientRect();
    const touches = [[1, .3], [2, .7]].map(([identifier, x]) => ({ identifier, target, clientX: rect.left + rect.width * x, clientY: rect.top + rect.height * .2 }));
    target.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true, cancelable: true }), { touches }));
  });
  const adjustment = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
  await expect(adjustment).toHaveAttribute("aria-modal", "false");
  await page.frameLocator(frame).locator("[data-editor-adjusting]").evaluate((target) => {
    const rect = target.getBoundingClientRect();
    const touches = [[1, .1], [2, .9]].map(([identifier, x]) => ({ identifier, target, clientX: rect.left + rect.width * x, clientY: rect.top + rect.height * .2 }));
    target.dispatchEvent(Object.assign(new Event("touchmove", { bubbles: true, cancelable: true }), { touches }));
    target.dispatchEvent(Object.assign(new Event("touchend", { bubbles: true, cancelable: true }), { touches: [], changedTouches: touches }));
  });
  await expect(adjustment.locator("output")).toHaveText("200%");
  await adjustment.getByRole("button", { name: "Hoàn tất" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:moonlit-garden:v1")!).imageTransforms["closing-background"]?.scale)).toBe(2);
  await context.close();
});

test("legacy hero image and crop are inherited until the closing image is edited", async ({ page }) => {
  await page.addInitScript((presentation) => {
    localStorage.setItem("hy:invitation-images:moonlit-garden:v1", JSON.stringify({ hero: "/images/couple.jpg" }));
    localStorage.setItem("hy:presentation:moonlit-garden:v1", JSON.stringify({
      ...presentation, imageTransforms: { hero: { source: "/images/couple.jpg", scale: 1.6, positionX: .1, positionY: 0, fit: "cover" } },
    }));
  }, defaultPresentation("moonlit-garden"));
  await page.goto("/editor/moonlit-garden");
  const preview = page.frameLocator(frame);
  const photo = preview.locator(`${slot} img`);
  await expect(photo).toHaveAttribute("src", /couple/);
  await expect.poll(() => photo.evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
});
