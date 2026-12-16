import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { defaultPresentation, resolveWeddingDocument } from "../src/lib/wedding-document";
import { clickPreviewElement } from "./editor-preview-pointer";

test("configured venue and gift QR photos can be replaced without cropping QR images", async ({ page }) => {
  const template = templates.find((item) => item.slug === "dear-love")!;
  const wedding = weddingForTemplate(template);
  const base = defaultPresentation(template.slug);
  const document = resolveWeddingDocument(wedding, base, template.slug);
  const giftSettings = { ...document.giftSettings, enabled: true, animation: false, recipients: { ...document.giftSettings.recipients, bride: { ...document.giftSettings.recipients.bride, enabled: true, bankName: "Ngân hàng", accountHolder: "Thanh Ha", accountNumber: "123456", qrImage: "/images/flowers.jpg" } } };
  await page.goto("/editor/dear-love");
  await page.evaluate((value) => localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(value)), {
    ...base, weddingEvents: document.weddingEvents.map((event, index) => index === 0 ? { ...event, image: "/images/table.jpg" } : event), giftSettings,
  });
  await page.reload();
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const venue = frame.locator('[data-invitation-image-id="venue:bride"]');
  await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await app.getByRole("button", { name: `Xem Địa điểm ${document.weddingEvents[0].venue}` }).click();
  await clickPreviewElement(page, '[data-invitation-image-id="venue:bride"]');
  const venueFile = page.waitForEvent("filechooser");
  await clickPreviewElement(page, "#editor-image-toolbar button");
  await (await venueFile).setFiles("public/images/couple.jpg");
  await expect(venue.locator("img")).toHaveAttribute("src", /^blob:/);
  await app.getByRole("button", { name: `Xem Mã QR ${document.giftSettings.recipients.bride.name}` }).click();
  const qr = frame.locator('[data-invitation-image-id="gift:bride:qr"]');
  await clickPreviewElement(page, '[data-invitation-image-id="gift:bride:qr"]');
  const qrFile = page.waitForEvent("filechooser");
  await clickPreviewElement(page, "#editor-image-toolbar button");
  await (await qrFile).setFiles("public/images/wedding-hero.jpg");
  await expect(qr.locator("img")).toHaveAttribute("src", /^blob:/);
  await expect(qr.locator("img")).toHaveCSS("object-fit", "contain");
  await page.reload();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!));
  expect(stored.weddingEvents[0].image).toMatch(/^local-image:/);
  expect(stored.giftSettings.recipients.bride.qrImage).toMatch(/^local-image:/);
});
