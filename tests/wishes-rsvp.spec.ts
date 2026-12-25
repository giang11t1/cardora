import { expect, test, type FrameLocator, type Page } from "@playwright/test";

async function checkRsvpSuppression(page: Page, invitation: Page | FrameLocator) {
  const wishes = invitation.locator(".floating-wishes");
  await expect(wishes).toBeVisible();
  await invitation.getByRole("button", { name: "Ẩn lời chúc", exact: true }).click();
  await expect(invitation.locator(".live-wish-feed")).toHaveCount(0);
  await invitation.locator("#rsvp").scrollIntoViewIfNeeded();
  await expect(wishes).toBeHidden();
  const rsvp = invitation.locator("#rsvp");
  await expect(rsvp.locator('input[name="fullName"]')).toBeVisible();
  await expect(rsvp.getByRole("checkbox")).toHaveCount(0);
  await rsvp.locator('input[name="attendeeCount"]').fill("2");
  await expect(rsvp.locator('input[name="attendeeCount"]')).toHaveValue("2");
  await expect(rsvp.locator('button[type="submit"]')).toBeEnabled();
  await expect(invitation.locator(".wedding-music-toggle")).toBeVisible();
  for (const control of await rsvp.locator("input, select, textarea, button").all()) {
    if (!await control.isVisible()) continue;
    if (await control.evaluate((element) => element.closest('.rsvp-event-expand[data-expanded="false"]') !== null)) continue;
    await control.scrollIntoViewIfNeeded();
    const overlaps = await control.evaluate((element) => {
      const a = element.getBoundingClientRect();
      const b = document.querySelector(".wedding-music-toggle")!.getBoundingClientRect();
      return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    });
    expect(overlaps, await control.evaluate((element) => element.outerHTML)).toBe(false);
  }
  await invitation.locator(".wedding-hero").scrollIntoViewIfNeeded();
  await expect(wishes).toBeVisible();
  await expect(invitation.getByRole("button", { name: "Hiện lời chúc", exact: true })).toBeVisible();
  await expect(invitation.locator(".live-wish-feed")).toHaveCount(0);
  await invitation.getByRole("button", { name: "Hiện lời chúc", exact: true }).click();
  await expect(invitation.locator(".live-wish-feed")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("standalone mobile invitation suppresses wishes without changing preference", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.clock.setFixedTime(new Date("2026-12-01T10:00:00Z"));
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await checkRsvpSuppression(page, page);
});

test("quick preview and template detail suppress wishes around RSVP", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2026-12-01T10:00:00Z"));
  await page.goto("/templates/dear-love");
  await checkRsvpSuppression(page, page.frameLocator(".detail-live-preview:visible iframe"));
  await page.goto("/templates");
  await page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Dear Love" }) }).getByRole("button", { name: "Xem trước" }).click();
  const quick = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" }).frameLocator("iframe");
  await checkRsvpSuppression(page, quick);
  await quick.getByRole("button", { name: "Mở hộp lời chúc" }).click();
  await quick.getByLabel("Tên trên lời chúc").fill("Khách xem thử");
  await quick.getByLabel("Lời chúc nổi").fill("Chúc hai bạn hạnh phúc");
  await quick.locator(".wish-compose").getByRole("button", { name: "Gửi lời chúc" }).click();
  await expect(quick.locator(".floating-wish-bubble").last()).toContainText("Chúc hai bạn hạnh phúc");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith(":guestbook")))).toEqual([]);
});

test("editor effects preview is sample-only and stops on RSVP and tab change", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T10:00:00Z"));
  await page.goto("/editor/the-eternity");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  await expect(frame.locator("#rsvp")).toHaveCount(1);
  await expect(frame.locator(".floating-wishes")).toHaveCount(0);
  await expect(frame.locator(".guestbook-entries blockquote")).toHaveCount(0);
  await expect(frame.locator(".wedding-music-toggle")).toBeVisible();
  await page.getByRole("button", { name: "Lời chúc trực tiếp", exact: true }).click();
  const settings = page.getByRole("region", { name: "Cài đặt lời chúc trực tiếp" });
  await settings.getByRole("button", { name: "Xem thử hiệu ứng" }).click();
  await expect(frame.locator(".floating-wish-bubble")).toHaveCount(3);
  await expect(frame.locator(".wish-controls")).toHaveCount(0);
  await expect(frame.locator(".floating-wishes")).toHaveCount(0, { timeout: 10000 });
  await settings.getByRole("button", { name: "Xem thử hiệu ứng" }).click();
  await expect(frame.locator(".floating-wishes")).toBeVisible();
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await expect(frame.locator(".floating-wishes")).toHaveCount(0);
  await page.getByRole("button", { name: "Lời chúc trực tiếp", exact: true }).click();
  await settings.getByRole("button", { name: "Xem thử hiệu ứng" }).click();
  await expect(frame.locator(".floating-wishes")).toBeVisible();
  await page.locator(".editor-canvas-scroll").evaluate((workspace) => {
    const iframe = workspace.querySelector("iframe")!;
    const target = iframe.contentDocument!.getElementById("rsvp")!;
    const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
    workspace.scrollTop += iframe.getBoundingClientRect().top + target.getBoundingClientRect().top * scale - workspace.getBoundingClientRect().top;
  });
  await expect(frame.locator(".floating-wishes")).toHaveCount(0);
  await expect(frame.locator('#rsvp input[name="fullName"]')).toBeVisible();
  await expect(frame.locator('#rsvp input[name="attendeeCount"]')).toBeVisible();
  await page.locator(".editor-canvas-scroll").evaluate((workspace) => { workspace.scrollTop = 0; });
  await expect(frame.locator(".floating-wishes")).toHaveCount(0);
  await settings.getByRole("checkbox", { name: "Cho phép gửi lời chúc" }).uncheck();
  await settings.getByRole("checkbox", { name: "Bật lời chúc trực tiếp" }).uncheck();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:the-eternity:v1")!).liveWishes)).toMatchObject({ allowSubmissions: false, enabled: false });
  await page.goto("/demo/the-eternity");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".floating-wishes")).toHaveCount(0);
  await expect(page.locator("#guestbook")).toHaveCount(1);
  await expect(page.locator("#guestbook form")).toHaveCount(0);
  await page.goto("/editor/the-eternity");
  await page.getByRole("button", { name: "Lời chúc trực tiếp", exact: true }).click();
  await page.getByRole("checkbox", { name: "Bật sổ lời chúc" }).uncheck();
  await page.goto("/demo/the-eternity");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator("#guestbook")).toHaveCount(0);
});
