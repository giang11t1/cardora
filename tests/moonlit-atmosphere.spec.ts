import { expect, test } from "@playwright/test";
import { pngFixture } from "./image-upload-fixtures";

const frame = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible';
const slot = '[data-invitation-image-id="moonlit-atmosphere"]';

for (const width of [390, 1440]) {
  test(`Moonlit decorative image replacement and positioning at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/editor/moonlit-garden");
    const preview = page.frameLocator(frame);
    const photo = preview.locator(slot);
    await expect(photo.locator("img")).toHaveAttribute("src", /garden-candles/);
    const before = await photo.evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }));
    await page.locator(".editor-canvas-scroll:visible").evaluate((canvas) => {
      const iframe = canvas.querySelector("iframe")!;
      const photo = iframe.contentDocument!.querySelector('[data-invitation-image-id="moonlit-atmosphere"]')!;
      const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
      canvas.scrollTop += iframe.getBoundingClientRect().top + photo.getBoundingClientRect().top * scale - canvas.getBoundingClientRect().top;
    });
    await photo.evaluate((node) => node.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await expect(photo).toHaveAttribute("data-editor-selected", "true");
    const chooser = page.waitForEvent("filechooser");
    await preview.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
    await (await chooser).setFiles("public/images/couple.jpg");
    await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
    const savedImages = () => page.evaluate(() => JSON.parse(localStorage.getItem("hy:invitation-images:moonlit-garden:v1")!));
    const first = (await savedImages())["moonlit-atmosphere"];
    expect(first).toMatch(/^local-image:/);
    expect(Object.keys(await savedImages())).toEqual(["moonlit-atmosphere"]);
    await expect(photo).toHaveText("");
    await expect(preview.locator(".moonlit-night-photo figcaption")).toHaveText("Một đêm đáng nhớ");
    await preview.getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
    const adjustment = page.getByRole("dialog", { name: "Căn chỉnh ảnh", exact: true });
    await adjustment.getByRole("slider", { name: "Thu phóng ảnh" }).fill("180");
    const crop = adjustment.locator(".image-adjustment-frame");
    const rect = (await crop.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 2 + 25, rect.y + rect.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    await adjustment.getByRole("button", { name: "Hoàn tất" }).click();
    const storedTransform = () => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:moonlit-garden:v1")!).imageTransforms["moonlit-atmosphere"]);
    await expect.poll(async () => (await storedTransform())?.scale).toBe(1.8);
    const transform = await storedTransform();
    expect(Math.abs(transform.positionX) + Math.abs(transform.positionY)).toBeGreaterThan(0);
    await expect.poll(() => photo.locator("img").evaluate((image) => image.style.getPropertyPriority("width"))).toBe("important");
    expect(await photo.evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }))).toEqual(before);
    await page.getByRole("button", { name: "Thông tin", exact: true }).first().click();
    await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
    await page.reload();
    await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
    expect((await savedImages())["moonlit-atmosphere"]).toBe(first);
    expect(await storedTransform()).toEqual(transform);
    const demo = await page.context().newPage();
    await demo.emulateMedia({ reducedMotion: "reduce" });
    await demo.goto("/demo/moonlit-garden?autoPreview=true");
    await demo.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const demoImage = demo.locator(`${slot} img`);
    await expect(demoImage).toHaveAttribute("src", /^blob:/);
    await demo.locator(slot).scrollIntoViewIfNeeded();
    await expect.poll(() => demoImage.evaluate((image) => image.style.getPropertyPriority("width"))).toBe("important");
    await demo.close();
    await page.locator(".editor-canvas-scroll:visible").evaluate((canvas) => {
      const iframe = canvas.querySelector("iframe")!;
      const photo = iframe.contentDocument!.querySelector('[data-invitation-image-id="moonlit-atmosphere"]')!;
      const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
      canvas.scrollTop += iframe.getBoundingClientRect().top + photo.getBoundingClientRect().top * scale - canvas.getBoundingClientRect().top;
    });
    await photo.evaluate((node) => node.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const replacement = page.waitForEvent("filechooser");
    await preview.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
    await (await replacement).setFiles({ name: "replacement.png", mimeType: "image/png", buffer: pngFixture(500, 300, true) });
    await expect.poll(async () => (await savedImages())["moonlit-atmosphere"]).not.toBe(first);
    expect(await storedTransform()).toBeUndefined();
    expect(Object.keys(await savedImages())).toEqual(["moonlit-atmosphere"]);
  });
}
