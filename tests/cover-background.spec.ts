import { expect, test } from "@playwright/test";
import { defaultPresentation } from "../src/lib/wedding-document";

test("cover contrast preserves explicit text and image settings and removes the overlay without an image", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
  await page.evaluate((initial) => {
    const key = "hy:presentation:hy-su:v1";
    const saved = JSON.parse(localStorage.getItem(key) ?? JSON.stringify(initial));
    localStorage.setItem(key, JSON.stringify({
      ...saved, textElements: { "hero.bride": { styles: { color: "#123456" } } },
      heroBackground: { visible: true, overlayColor: "#ffffff", overlayOpacity: 0.4, positionX: 70, zoom: 1.2, brightness: 0.6, blur: 8 },
    }));
    localStorage.setItem("hy:invitation-images:hy-su:v1", JSON.stringify({ "hero-background": "/images/flowers.jpg" }));
  }, defaultPresentation("hy-su"));
  await page.reload();
  const app = page.locator(".editor-app:visible");
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const root = preview.locator(".invitation-theme");
  await expect(root).toHaveAttribute("data-editor-preview-hydrated", "true");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
  const settings = app.getByRole("region", { name: "Ảnh nền trang bìa" });
  await expect(preview.locator(".hero-background-overlay")).toHaveCSS("opacity", "0.4");
  await expect(preview.locator(".hero-background")).toHaveAttribute("style", /--hero-position: 70% 50%/);
  await expect(preview.locator(".hero-background .photo")).toHaveCSS("filter", "none");
  await expect(preview.locator('[data-text-id="hero.bride"]')).toHaveCSS("color", "rgb(18, 52, 86)");
  await expect.poll(() => preview.locator(".traditional-invitation").evaluate((el) => getComputedStyle(el, "::before").content)).toBe("none");
  await settings.getByRole("button", { name: "Xóa ảnh nền" }).click();
  await expect(preview.locator(".hero-background img")).toHaveCount(0);
  await expect(preview.locator(".hero-background-overlay")).toHaveCount(0);
  await expect(preview.locator(".traditional-hero")).toHaveCSS("background-color", "rgb(133, 37, 45)");
  await expect.poll(() => preview.locator(".traditional-invitation").evaluate((el) => getComputedStyle(el, "::before").content)).toBe("none");
  await settings.getByRole("button", { name: "Khôi phục mặc định" }).click();
  await expect(preview.locator(".hero-background img")).toHaveCount(0);
  const demo = await page.context().newPage();
  await demo.goto("/demo/hy-su?autoPreview=true&freshEditor=true");
  await demo.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(demo.locator(".hero-background img")).toHaveCount(0);
  await expect(demo.locator('[data-text-id="hero.bride"]')).toHaveCSS("color", "rgb(18, 52, 86)");
  await demo.close();
});

test("cover uses the invitation canvas and saves a background", async ({ page }, testInfo) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa" }).click();
  await expect(frame.locator(".journey-hero")).toBeVisible();
  await expect(app.locator(".atelier-editor")).toHaveCount(0);
  const groom = frame.locator('[data-hero-field="groomName"]');
  await groom.dblclick();
  await expect(groom).toHaveAttribute("contenteditable", "plaintext-only");
  await groom.fill("Minh Khang");
  await groom.press("Enter");
  await expect(groom).toHaveText("Minh Khang");
  const bride = frame.locator('[data-hero-field="brideName"]');
  const frameElement = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const frameGeometry = await frameElement.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, scale: rect.width / (element as HTMLIFrameElement).offsetWidth };
  });
  const brideGeometry = await bride.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.dblclick(frameGeometry.x + brideGeometry.x * frameGeometry.scale, frameGeometry.y + brideGeometry.y * frameGeometry.scale);
  await expect(bride).toHaveAttribute("contenteditable", "plaintext-only");
  await bride.fill("Ngọc Anh");
  await bride.press("Enter");
  await expect(bride).toHaveText("Ngọc Anh");
  const settings = app.getByRole("region", { name: "Ảnh nền trang bìa" });
  await expect(frame.locator(".hero-background img")).toHaveCount(0);
  const input = page.waitForEvent("filechooser");
  await settings.getByRole("button", { name: "Thay ảnh nền", exact: true }).click();
  await (await input).setFiles("public/images/flowers.jpg");
  const background = frame.locator('[data-invitation-image-id="hero-background"] img');
  await expect(background).toHaveAttribute("src", /^blob:/);
  const frameBox = await page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').boundingBox();
  await page.mouse.click(frameBox!.x + 8, frameBox!.y + 250);
  await expect(frame.locator('[data-invitation-image-id="hero-background"]')).toHaveAttribute("data-editor-selected", "true");
  await expect(frame.getByRole("button", { name: "Thay ảnh nền" })).toBeVisible();
  await settings.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(background).toHaveCount(0);
  await settings.getByRole("button", { name: "Làm lại" }).click();
  await expect(background).toHaveAttribute("src", /^blob:/);
  await settings.locator(".module-photo").scrollIntoViewIfNeeded();
  await expect(settings.getByRole("img", { name: "Ảnh nền trang bìa" })).toHaveAttribute("src", /^blob:/);
  await expect(app.getByRole("complementary", { name: "Thông tin thiệp" }).getByRole("img", { name: "Ảnh nền trang bìa" })).toHaveAttribute("src", /^blob:/);
  await settings.getByRole("slider", { name: "Độ đậm lớp phủ" }).fill("0.4");
  await settings.getByRole("slider", { name: "Vị trí ngang" }).fill("70");
  await settings.getByRole("slider", { name: "Thu phóng" }).fill("1.2");
  await expect(frame.locator(".hero-background-overlay")).toHaveCSS("opacity", "0.4");
  await settings.locator(".module-photo").scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("cover-editor.png"), animations: "disabled" });
  await page.reload();
  await expect(background).toHaveAttribute("src", /^blob:/);
  await expect(frame.locator(".hero-background-overlay")).toHaveCSS("opacity", "0.4");
  const popup = page.waitForEvent("popup");
  await app.getByRole("link", { name: "Xem trước" }).click();
  const preview = await popup;
  await preview.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(preview.locator('[data-invitation-image-id="hero-background"] img')).toHaveAttribute("src", /^blob:/);
  await expect(preview.locator('[data-hero-field="groomName"]')).toHaveText("Minh Khang");
  await expect(preview.locator('[data-hero-field="brideName"]')).toHaveText("Ngọc Anh");
  await expect(preview.locator('[data-hero-field="groomName"]')).not.toHaveAttribute("contenteditable");
  await expect(preview.locator(".hero-background-overlay")).toHaveCSS("opacity", "0.4");
  await preview.screenshot({ path: testInfo.outputPath("invitation-preview.png"), animations: "disabled" });
});

for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
  test(`${slug} displays the template hero in the cover editor`, async ({ page }) => {
    await page.goto(`/editor/${slug}`);
    const app = page.locator(".editor-app:visible");
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa" }).click();
    await expect(frame.locator(".hero-background")).toHaveCount(1);
    await expect(frame.locator(".wedding-hero")).toBeVisible();
    await expect(app.locator(".atelier-editor")).toHaveCount(0);
    const chooser = page.waitForEvent("filechooser");
    await app.getByRole("region", { name: "Ảnh nền trang bìa" }).getByRole("button", { name: "Thay ảnh nền", exact: true }).click();
    await (await chooser).setFiles("public/images/flowers.jpg");
    await expect(frame.locator('[data-invitation-image-id="hero-background"] img')).toHaveAttribute("src", /^blob:/);
  });
}
