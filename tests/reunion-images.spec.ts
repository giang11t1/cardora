import { expect, test, type Page } from "@playwright/test";
import { defaultReunionContent, reunionDraftKey, reunionImages, type ReunionContent } from "../src/lib/reunion-content";
import { defaultMusicSettings } from "../src/lib/wedding-audio";
import { clickPreviewElement } from "./editor-preview-pointer";

const draftId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const iframe = 'iframe[title="Xem trước thiệp họp lớp"]';
const owner = (id: string) => id.startsWith("gallery:") ? `[data-gallery-image-id="${id.slice(8)}"]` : `[data-invitation-image-id="${id}"]`;

async function seed(page: Page, content = defaultReunionContent()) {
  await page.addInitScript(({ key, record }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(record));
  }, { key: reunionDraftKey(draftId), record: { version: 1, id: draftId, templateSlug: "the-reunion",
    title: "Ảnh kỷ niệm", content, themeVariant: "original", music: defaultMusicSettings } });
}

async function photo(page: Page, id: string) {
  const target = page.frameLocator(iframe).locator(owner(id));
  await expect(target).toBeAttached();
  await page.locator(iframe).evaluate((frame: HTMLIFrameElement, selector) => {
    const target = frame.contentDocument!.querySelector(selector)!;
    const canvas = frame.closest(".editor-canvas-scroll")!;
    const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
    canvas.scrollTop += frame.getBoundingClientRect().top + target.getBoundingClientRect().top * scale - canvas.getBoundingClientRect().top - 80;
  }, owner(id));
  await expect.poll(() => target.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  return target;
}

async function select(page: Page, id: string) {
  const target = await photo(page, id);
  await target.locator("img").dispatchEvent("click");
  await expect(target).toHaveAttribute("data-editor-selected", "true");
  await expect(page.locator(".editor-panel-heading h2")).toHaveText("Hình ảnh");
  return target;
}

async function stored(page: Page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).content as ReunionContent, reunionDraftKey(draftId));
}

for (const width of [1440, 390]) {
  test(`all Reunion photo slots support independent replacement, crop and reload at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seed(page);
    await page.goto(`/editor/${draftId}`, { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.locator(iframe).evaluate((frame: HTMLIFrameElement) => frame.offsetHeight)).toBeGreaterThan(1000);
    const ids = reunionImages(defaultReunionContent()).map((image) => image.id);
    const frame = await page.locator(iframe).elementHandle();
    let reloads = 0;
    page.on("framenavigated", (child) => { if (child.url().includes("/demo/the-reunion")) reloads++; });
    const expected: Record<string, { src: string; scale: number }> = {};
    for (const [index, id] of ids.entries()) {
      const target = await select(page, id);
      const geometry = await target.evaluate((element) => {
        const photo = element.querySelector(".module-photo")!;
        return { width: photo.clientWidth, height: photo.clientHeight, rotation: getComputedStyle(element).transform, caption: element.parentElement?.querySelector("figcaption")?.textContent };
      });
      const chooser = page.waitForEvent("filechooser");
      await page.frameLocator(iframe).locator("#editor-image-toolbar").getByRole("button", { name: "Đổi ảnh", exact: true }).dispatchEvent("click");
      await (await chooser).setFiles("public/images/couple.jpg");
      await expect(target.locator("img")).toHaveAttribute("src", /^blob:/);
      await page.locator(".editor-panel-content").getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
      await expect(dialog.getByRole("button", { name: "Hoàn tất" })).toBeEnabled();
      const scale = 1.25 + index * .05;
      await dialog.getByRole("slider", { name: "Thu phóng ảnh" }).fill(String(Math.round(scale * 100)));
      await expect(dialog.locator("output")).toHaveText(`${Math.round(scale * 100)}%`);
      if (index === 0) {
        const crop = dialog.locator(".image-adjustment-frame");
        await crop.evaluate((element) => {
          element.setPointerCapture = () => {};
          const rect = element.getBoundingClientRect();
          const send = (type: string, x: number, y: number) => element.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerType: "mouse", pointerId: 1, clientX: rect.x + x, clientY: rect.y + y,
          }));
          send("pointerdown", 50, 50); send("pointermove", 65, 75); send("pointerup", 65, 75);
        });
      }
      await dialog.getByRole("button", { name: "Hoàn tất" }).click();
      const image = reunionImages(await stored(page)).find((image) => image.id === id)!;
      expected[id] = { src: image.src, scale };
      expect(image.transform?.scale).toBeCloseTo(scale);
      if (index === 0) expect(image.transform?.positionY).not.toBe(0);
      await expect.poll(() => target.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
      expect(await target.evaluate((element) => {
        const photo = element.querySelector(".module-photo")!;
        return { width: photo.clientWidth, height: photo.clientHeight, rotation: getComputedStyle(element).transform, caption: element.parentElement?.querySelector("figcaption")?.textContent };
      })).toEqual(geometry);
      await expect(page.frameLocator(iframe).locator(".reunion-lightbox[open]")).toHaveCount(0);
    }
    expect(reloads).toBe(0);
    expect(await frame!.evaluate((element) => element.isConnected)).toBe(true);
    const save = page.getByRole("button", { name: "Lưu bản nháp", exact: true });
    if (width < 768) await page.getByLabel("Thao tác khác", { exact: true }).click();
    await save.filter({ visible: true }).click();
    await page.reload();
    for (const id of ids) {
      const image = reunionImages(await stored(page)).find((image) => image.id === id)!;
      expect(image.src).toBe(expected[id].src);
      expect(image.transform?.scale).toBeCloseTo(expected[id].scale);
      const target = await photo(page, id);
      await expect.poll(() => target.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
    }
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.locator(".publishing-plan.selected")).toContainText("Basic");
    await page.getByRole("button", { name: "Đóng", exact: true }).click();
    const demo = await page.context().newPage();
    await demo.goto(`/demo/the-reunion?draft=${draftId}`);
    await demo.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
    for (const id of ids) {
      const target = demo.locator(owner(id));
      await target.scrollIntoViewIfNeeded();
      await expect(target.locator("img")).toHaveAttribute("src", /^blob:/);
      await expect.poll(() => target.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
    }
    await demo.close();
  });
}

test("Reunion uses shared mobile pinch, drag, reset and replacement controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page);
  await page.goto(`/editor/${draftId}`);
  const target = await select(page, "hero");
  await target.evaluate((element) => {
    const view = element.ownerDocument.defaultView!;
    const rect = element.getBoundingClientRect();
    const touch = (identifier: number, x: number) => ({ identifier, target: element, clientX: rect.x + x, clientY: rect.y + 50 });
    const event = new view.Event("touchstart", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: [touch(1, 60), touch(2, 120)] });
    element.dispatchEvent(event);
  });
  const dialog = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
  await expect(dialog).toHaveClass(/image-adjustment-direct/);
  await target.locator(".module-photo").evaluate((element) => {
    const view = element.ownerDocument.defaultView!, rect = element.getBoundingClientRect();
    const touch = (identifier: number, x: number) => ({ identifier, target: element, clientX: rect.x + x, clientY: rect.y + 70 });
    const move = new view.Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(move, "touches", { value: [touch(1, 50), touch(2, 190)] });
    element.dispatchEvent(move);
    const end = new view.Event("touchend", { bubbles: true, cancelable: true });
    Object.defineProperties(end, { touches: { value: [] }, changedTouches: { value: [touch(1, 50), touch(2, 190)] } });
    element.dispatchEvent(end);
  });
  await expect.poll(() => dialog.getByRole("slider", { name: "Thu phóng ảnh" }).inputValue()).not.toBe("100");
  await dialog.getByRole("button", { name: "Hoàn tất" }).click();
  expect((await stored(page)).cover?.transform?.scale).toBeGreaterThan(1);
  await select(page, "hero");
  await page.locator(".editor-panel-content").getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
  await dialog.getByRole("button", { name: "Đặt lại", exact: true }).click();
  await expect(dialog.locator("output")).toHaveText("100%");
  await dialog.getByRole("button", { name: "Hoàn tất" }).click();
  expect((await stored(page)).cover?.transform?.scale).toBe(1);
  await page.locator(".editor-panel-content").getByRole("button", { name: "Khôi phục ảnh mặc định", exact: true }).click();
  expect((await stored(page)).cover?.src).toBe(defaultReunionContent().cover?.src);
  expect((await stored(page)).cover?.transform).toBeUndefined();
});

test("real desktop preview clicks select photos and double clicks open the shared crop editor", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seed(page);
  await page.goto(`/editor/${draftId}`);
  for (const id of ["letter", "gallery:school-days", "footer"]) {
    const target = await photo(page, id);
    await clickPreviewElement(page, owner(id));
    await expect(target).toHaveAttribute("data-editor-selected", "true");
    await expect(page.getByRole("dialog", { name: "Căn chỉnh ảnh" })).toHaveCount(0);
    await clickPreviewElement(page, owner(id));
    const dialog = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
    await expect(page.frameLocator(iframe).locator(".reunion-lightbox[open]")).toHaveCount(0);
  }
});

test.describe("mobile photo navigation", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("real taps select a photo, double tap adjusts, and edits preserve text fields", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await seed(page);
    await page.goto(`/editor/${draftId}`);
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByLabel("Tên lớp", { exact: true }).fill("12A ảnh mới");
    await page.getByLabel("Thư mời").fill("Hẹn các bạn về trường.");
    await page.getByRole("button", { name: "Thu gọn bảng công cụ", exact: true }).click();
    const target = await photo(page, "hero");
    const tap = async () => {
      const point = await page.locator(iframe).evaluate((frame: HTMLIFrameElement) => {
        const rect = frame.contentDocument!.querySelector('[data-invitation-image-id="hero"]')!.getBoundingClientRect();
        const outer = frame.getBoundingClientRect(), scale = outer.width / frame.offsetWidth;
        return { x: outer.x + (rect.x + rect.width / 2) * scale, y: outer.y + (rect.y + rect.height / 2) * scale };
      });
      await page.touchscreen.tap(point.x, point.y);
    };
    await tap();
    await expect(target).toHaveAttribute("data-editor-selected", "true");
    await expect(page.locator(".editor-panel-heading h2")).toHaveText("Hình ảnh");
    await tap();
    const dialog = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("slider", { name: "Thu phóng ảnh" }).fill("180");
    await dialog.getByRole("button", { name: "Hoàn tất" }).click();
    expect(await stored(page)).toMatchObject({ className: "12A ảnh mới", invitationLetter: "Hẹn các bạn về trường.", cover: { transform: { scale: 1.8 } } });
    await page.getByRole("button", { name: "Thu gọn bảng công cụ", exact: true }).click();
    await page.reload();
    expect(await stored(page)).toMatchObject({ className: "12A ảnh mới", invitationLetter: "Hẹn các bạn về trường.", cover: { transform: { scale: 1.8 } } });
  });
});

test("public asset URLs render all Reunion photo slots and source-bound crops", async ({ page }) => {
  const publicationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const path = `cccccccc-cccc-4ccc-8ccc-cccccccccccc/${draftId}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp`;
  const src = `/api/public-invitation-asset?${new URLSearchParams({ path, publication_id: publicationId })}`;
  const transform = { scale: 1.7, fit: "cover" as const, positionX: .1, positionY: -.1, source: src };
  const base = defaultReunionContent();
  const content: ReunionContent = {
    ...base, cover: { ...base.cover!, src, transform },
    photos: Object.fromEntries(["letter", "schedule", "memories", "footer"].map((id) => [id, {
      id, src, alt: id, caption: id, crop: "cover", focalX: 50, focalY: 50, aspectRatio: 1.4, transform,
    }])),
    gallery: base.gallery.map((image) => ({ ...image, src, transform })),
  };
  await page.route("**/api/public-invitation-asset?**", (route) => route.fulfill({ path: "public/images/reunion/alumni.webp", contentType: "image/webp" }));
  await seed(page, content);
  await page.goto(`/demo/the-reunion?draft=${draftId}`);
  await page.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
  for (const image of reunionImages(content)) {
    const target = page.locator(owner(image.id));
    await target.scrollIntoViewIfNeeded();
    await expect(target.locator("img")).toHaveAttribute("src", new URL(image.src, page.url()).href);
    await expect.poll(() => target.locator("img").evaluate((img) => img.style.getPropertyPriority("width"))).toBe("important");
  }
  await expect(page.locator("#editor-image-toolbar")).toHaveCount(0);
});
