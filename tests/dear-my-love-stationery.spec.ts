import { expect, test } from "@playwright/test";

const slug = "the-dear-my-love";

for (const width of [320, 390, 1440]) {
  test(`stationery layout and controls at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/demo/${slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const rsvp = page.locator("#rsvp");
    await expect(rsvp.getByText("Be our guest")).toBeVisible();
    await expect(rsvp.locator('input[name="attendance"]')).toHaveCount(2);
    await rsvp.getByRole("button", { name: "Thêm người" }).click();
    await expect(rsvp.locator('[name="attendeeCount"]')).toHaveValue("2");
    await rsvp.getByText("Tôi không thể tham dự").click();
    await expect(rsvp.locator('[name="attendeeCount"]')).toHaveCount(0);
    await rsvp.getByText("Tôi sẽ tham dự", { exact: true }).click();
    await rsvp.getByText("Cô dâu", { exact: true }).click();
    await rsvp.locator('[name="fullName"]').fill("Khách thử nghiệm");
    await rsvp.locator('button[type="submit"]').click();
    await expect(rsvp.getByRole("status")).toContainText("Đã lưu");
    const screenshotStyle = ".demo-toolbar, .invitation-locale-switcher, .skip-link, .wedding-music, .floating-wishes { visibility: hidden !important; }";
    await rsvp.screenshot({ path: testInfo.outputPath(`rsvp-${width}.png`), style: screenshotStyle });
    const guestbook = page.locator("#guestbook");
    await expect(guestbook.getByText("Letters of Love")).toBeVisible();
    await guestbook.screenshot({ path: testInfo.outputPath(`guestbook-${width}.png`), style: screenshotStyle });
    await guestbook.locator('[name="name"]').fill("Người gửi");
    await guestbook.locator('[name="message"]').fill("Chúc hai bạn luôn hạnh phúc!");
    await guestbook.locator('button[type="submit"]').click();
    await expect(guestbook.getByRole("status")).toContainText("Đã gửi");
    await expect(guestbook.locator("blockquote")).toContainText(["Mai Anh", "Hoàng Nam", "Người gửi"]);
    await expect(guestbook.locator(".dml-letter-sent")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("English controls and minimum/maximum guest validation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/demo/${slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
  const rsvp = page.locator("#rsvp");
  await expect(rsvp.getByText("Will you join us?")).toBeVisible();
  await expect(rsvp.getByRole("button", { name: "Remove guest" })).toBeDisabled();
  for (let i = 0; i < 4; i++) await rsvp.getByRole("button", { name: "Add guest" }).click();
  await expect(rsvp.getByRole("button", { name: "Add guest" })).toBeDisabled();
  await rsvp.locator('[name="attendeeCount"]').fill("6");
  expect(await rsvp.locator('[name="attendeeCount"]').evaluate((node: HTMLInputElement) => node.validity.rangeOverflow)).toBe(true);
});

test("stationery controls follow the configured theme accent", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/demo/${slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.locator(".invitation-theme").evaluate((node: HTMLElement) => node.style.setProperty("--invitation-primary", "#1d5b78"));
  await expect(page.locator('#rsvp button[type="submit"]')).toHaveCSS("background-color", "rgb(29, 91, 120)");
  await expect(page.locator('#guestbook button[type="submit"]')).toHaveCSS("background-color", "rgb(29, 91, 120)");
});

test("entrance motion leaves fields usable and confirmed wishes animate into an envelope", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`/demo/${slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const rsvp = page.locator("#rsvp");
  await rsvp.locator('[name="fullName"]').scrollIntoViewIfNeeded();
  await expect(rsvp.locator(".wedding-form")).toHaveAttribute("data-dml-entered", "true");
  await rsvp.locator('[name="fullName"]').fill("Motion test");
  await expect(rsvp.locator('[name="fullName"]')).toHaveValue("Motion test");
  const guestbook = page.locator("#guestbook");
  await guestbook.locator('[name="name"]').fill("Motion test");
  await guestbook.locator('[name="message"]').fill("A little note");
  await guestbook.locator('button[type="submit"]').click();
  await expect(guestbook.getByRole("status")).toContainText("Đã gửi");
  await expect(guestbook.locator(".dml-sent-paper")).toHaveCSS("animation-name", "dml-paper-delivered");
});
