import { expect, test } from "@playwright/test";

for (const width of [320, 375, 390, 768, 1024, 1440]) {
  test(`Dear Love editorial layout fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/demo/dear-love?embed=true");
    const invitation = page.locator(".wedding-dear");
    await expect(invitation.locator(".dear-hero h1")).toBeVisible();
    await expect(invitation.locator(".love-timeline article")).toHaveCount(3);
    await expect(invitation.locator(".couple-grid article")).toHaveCount(2);
    await expect(invitation.locator(".venue-event")).toHaveCount(3);
    for (const selector of [".wedding-calendar", ".story-section", ".couple-section", ".module-gallery", ".wedding-venues", ".guestbook-section", ".rsvp-section", ".gift-section", ".wedding-closing"]) {
      await expect(invitation.locator(selector)).toHaveCount(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const storyColumns = await invitation.locator(".love-timeline article").first().evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
    expect(storyColumns).toBe(width <= 700 ? 1 : 2);
    const eventWidths = await invitation.locator(".venue-event").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
    expect(Math.min(...eventWidths)).toBeGreaterThanOrEqual(Math.min(width - 44, 400));
  });
}

test("Dear Love gallery and gift remain interactive", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo/dear-love?embed=true");
  await page.locator(".module-gallery-open").first().click();
  const album = page.getByRole("dialog", { name: "Album ảnh cưới" });
  await expect(album).toBeVisible();
  await album.getByRole("button", { name: "Ảnh tiếp theo" }).click();
  await expect(album).toContainText("2 /");
  await album.getByRole("button", { name: "Đóng album ảnh" }).click();
  await page.getByRole("button", { name: "Chạm để mở hộp quà" }).click();
  await expect(page.locator(".wedding-gift-dialog")).toBeVisible();
});

test("Dear Love supports English and working demo responses", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto("/demo/dear-love?embed=true");
  const invitation = page.locator(".invitation-theme");
  await expect(invitation).toHaveAttribute("lang", "en");
  await expect(invitation.locator(".story-section h2")).not.toHaveText("Chuyện chúng mình");
  const rsvp = invitation.locator("#rsvp");
  await rsvp.locator('input[name="fullName"]').fill("Test Guest");
  await rsvp.locator('button[type="submit"]').click();
  await expect(rsvp.locator('[role="status"]')).toBeVisible();
  const guestbook = invitation.locator("#guestbook");
  await guestbook.locator('input[name="name"]').fill("Test Guest");
  await guestbook.locator('textarea[name="message"]').fill("Wishing you a wonderful day.");
  await guestbook.locator('button[type="submit"]').click();
  await expect(guestbook.locator('[role="status"]')).toBeVisible();
});

test("thumbnail, detail and editor use the same Dear Love presentation", async ({ page }) => {
  await page.goto("/thumbnail/dear-love");
  await expect(page.locator(".wedding-dear .love-timeline article").first()).toHaveCSS("display", "grid");
  await expect(page.locator(".wedding-dear .dear-hero")).toHaveCSS("grid-template-columns", /.+/);
  await page.goto("/templates/dear-love");
  const detail = page.frameLocator(".detail-live-preview:visible iframe");
  await expect(detail.locator(".wedding-dear .dear-hero")).toBeVisible();
  await page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" }).click();
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  await expect(preview.locator(".wedding-dear .dear-hero")).toBeVisible();
  await expect(preview.locator('.couple-grid [data-invitation-image-id="groom"]')).toHaveCount(1);
  await expect(preview.locator(".wedding-dear")).toBeVisible();
});
