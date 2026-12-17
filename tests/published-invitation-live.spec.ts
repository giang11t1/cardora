import { expect, test } from "@playwright/test";

test("anonymous published invitation gift box and images", async ({ page, context, request }) => {
  test.skip(process.env.CARDORA_TEST_PUBLISHED_INVITATION !== "yes", "Requires access to the existing published invitation.");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/w/dinh-quan-ngoc-anh");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.getByRole("button", { name: "Chạm để mở hộp quà" }).click();
  const dialog = page.getByRole("dialog", { name: "Hộp quà mừng cưới" });
  const cards = dialog.locator(".gift-recipient-card");
  await expect(cards).toHaveCount(2);
  const avatarCount = await dialog.locator(".gift-recipient-avatar img").count();
  for (const card of await cards.all()) {
    for (const image of await card.locator(".gift-recipient-qr img, .gift-recipient-avatar img").all()) {
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(card.locator(".gift-recipient-qr img")).toHaveCount(1);
    expect(await card.locator(".gift-recipient-qr img").evaluate((element: HTMLImageElement) => new URL(element.src).pathname)).toBe("/api/public-invitation-asset");
    await card.getByRole("button", { name: "Sao chép số tài khoản" }).click();
    await expect(card.getByRole("status")).toContainText("Đã sao chép số tài khoản.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).not.toBe("");
    const downloading = page.waitForEvent("download");
    await card.getByRole("button", { name: "Tải ảnh QR" }).click();
    const download = await downloading;
    expect(await download.failure()).toBeNull();
  }
  await dialog.getByRole("button", { name: "Đóng hộp quà" }).click();
  const gallery = page.locator(".module-gallery-open img");
  const venues = page.locator("[data-invitation-image-id^='venue:'] img");
  console.log(`Published invitation image coverage: ${avatarCount} avatars, ${await gallery.count()} gallery images, ${await venues.count()} venue images`);
  for (const image of await page.locator(".module-gallery-open img, [data-invitation-image-id^='venue:'] img").all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  }
  const invalid = await request.get("/api/public-invitation-asset?path=12345678-1234-1234-1234-123456789abc%2F12345678-1234-1234-1234-123456789abc%2F12345678-1234-1234-1234-123456789abc.jpg");
  expect(invalid.status()).toBe(404);
  expect(invalid.headers()["cache-control"]).toContain("no-store");
  expect(errors).toEqual([]);
});
