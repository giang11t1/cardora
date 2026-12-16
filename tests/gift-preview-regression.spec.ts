import { expect, test } from "@playwright/test";

test("gift preview tracks settings and Premium eligibility without inventing QR codes", async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/hy-su");
  const indicator = page.locator(".editor-app:visible .editor-minimum-plan");
  await expect(indicator).toContainText("Basic");
  await page.getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
  const settings = page.getByRole("region", { name: "Cài đặt quà mừng cưới" });
  const toggle = settings.getByRole("checkbox", { name: "Bật phần quà mừng cưới" });
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const box = frame.locator(".wedding-gift-box");
  await expect(box).toHaveCount(0);
  await toggle.check();
  await expect(indicator).toContainText("Premium");
  await expect(box).toHaveCount(1);
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
  await settings.getByLabel("Tiêu đề hộp quà").fill("Lời yêu thương");
  await settings.getByLabel("Lời nhắn hộp quà").fill("Cảm ơn bạn đã đến");
  await settings.getByLabel("Kiểu hộp quà").selectOption("letter");
  await expect(box).toContainText("Lời yêu thương");
  await expect(box).toContainText("Cảm ơn bạn đã đến");
  await expect(box).toHaveClass(/gift-style-letter/);
  await box.getByRole("button", { name: "Chạm để mở hộp quà" }).evaluate((element: HTMLButtonElement) => element.click());
  const dialog = frame.getByRole("dialog", { name: "Hộp quà mừng cưới" });
  await expect(dialog).toContainText("Bật người nhận");
  await expect(dialog.locator(".gift-recipient-qr img")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Đóng hộp quà" }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(dialog).toHaveCount(0);
  const bride = settings.getByRole("group", { name: "Cô dâu", exact: true });
  await bride.getByRole("checkbox", { name: "Hiện người nhận cô dâu" }).check();
  await bride.getByLabel("Tên người nhận", { exact: true }).fill("Người nhận thử");
  await box.getByRole("button", { name: "Chạm để mở hộp quà" }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(dialog).toContainText("Người nhận thử");
  await expect(dialog).toContainText("Chưa có ảnh QR");
  await bride.getByLabel("Ảnh QR ngân hàng", { exact: true }).setInputFiles("public/images/flowers.jpg");
  await expect(dialog.locator(".gift-recipient-qr img")).toHaveCount(1);
  await expect.poll(() => dialog.locator(".gift-recipient-qr img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await bride.getByRole("checkbox", { name: "Hiện người nhận cô dâu" }).uncheck();
  await expect(dialog).toContainText("Bật người nhận");
  await expect(dialog.locator(".gift-recipient-qr img")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Đóng hộp quà" }).evaluate((element: HTMLButtonElement) => element.click());
  const href = await page.getByRole("link", { name: "Xem trước", exact: true }).getAttribute("href");
  const preview = await context.newPage();
  await preview.emulateMedia({ reducedMotion: "reduce" });
  await preview.goto(new URL(href!, page.url()).toString());
  const open = preview.getByRole("button", { name: "Mở thiệp cưới" });
  if (await open.isVisible()) await open.click();
  await expect(preview.locator(".wedding-gift-box")).toContainText("Lời yêu thương");
  await preview.close();
  await toggle.uncheck();
  await expect(box).toHaveCount(0);
  await expect(indicator).toContainText("Basic");
});

test("gift toggle renders in all nine editor templates", async ({ page }) => {
  for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
    await page.goto(`/editor/${slug}`);
    await page.getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
    const toggle = page.getByRole("region", { name: "Cài đặt quà mừng cưới" }).getByRole("checkbox", { name: "Bật phần quà mừng cưới" });
    const gift = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".wedding-gift-box");
    await toggle.check();
    await expect(gift, slug).toHaveCount(1);
    await toggle.uncheck();
    await expect(gift, slug).toHaveCount(0);
  }
});
