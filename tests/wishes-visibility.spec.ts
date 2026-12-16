import { expect, test } from "@playwright/test";

test("disabled floating wishes stay hidden without hiding the guestbook", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Lời chúc trực tiếp", exact: true }).click();
  const settings = page.getByRole("region", { name: "Cài đặt lời chúc trực tiếp" });
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(frame.locator("#guestbook")).toHaveCount(1);
  const toggle = settings.getByRole("checkbox", { name: "Bật lời chúc trực tiếp" });
  await toggle.uncheck();
  await settings.getByRole("button", { name: "Xem thử hiệu ứng" }).click();
  await expect(frame.locator(".floating-wishes")).toHaveCount(0);
  await expect(frame.locator("#guestbook")).toHaveCount(1);
  await toggle.check();
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-live-wishes-enabled", "true");
  await settings.getByRole("button", { name: "Xem thử hiệu ứng" }).click();
  await expect(frame.locator(".floating-wishes")).toBeAttached();
  await toggle.uncheck();
  await expect(frame.locator(".floating-wishes")).toHaveCount(0);
  await expect(frame.locator("#guestbook")).toHaveCount(1);
});
