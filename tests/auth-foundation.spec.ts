import { expect, test } from "@playwright/test";

test("public pages remain accessible and expose account navigation", async ({ page }) => {
  for (const route of ["/", "/templates/dear-love", "/demo/dear-love"]) {
    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
  }
  await page.goto("/");
  await expect(page.locator(".account-nav-desktop").getByRole("link", { name: "Đăng nhập" })).toBeVisible();
  await expect(page.locator(".account-nav-desktop").getByRole("link", { name: "Đăng ký" })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole("button", { name: "Mở menu" }).click();
  await expect(page.getByRole("navigation", { name: "Điều hướng di động" }).getByRole("link", { name: "Đăng nhập" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("protected pages reject an unauthenticated visitor without configuration", async ({ page }) => {
  for (const route of ["/thiep-cua-toi", "/tai-khoan", "/dat-lai-mat-khau"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/dang-nhap\?auth_error=config/);
    await expect(page.locator(".account-card:visible [role=alert]")).toContainText("chưa được cấu hình");
  }
});

test("account forms expose missing configuration and invalid confirmation", async ({ page }) => {
  await page.goto("/dang-ky");
  const form = page.locator(".account-form:visible");
  await form.getByLabel("Email").fill("guest@example.com");
  await form.getByLabel(/^Mật khẩu/).fill("password123");
  await form.getByLabel("Xác nhận mật khẩu").fill("different123");
  await form.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(form.getByRole("alert")).toContainText("chưa khớp");
  await form.getByLabel("Xác nhận mật khẩu").fill("password123");
  await form.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(form.getByRole("alert")).toContainText("chưa được cấu hình");
  await page.goto("/quen-mat-khau");
  await form.getByLabel("Email").fill("guest@example.com");
  await form.getByRole("button", { name: "Gửi liên kết" }).click();
  await expect(form.getByRole("alert")).toContainText("chưa được cấu hình");
});

test("invalid verification links fail closed without an open redirect", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=invalid&type=email&next=https%3A%2F%2Fexample.com");
  await expect(page).toHaveURL(/\/dang-nhap\?auth_error=link/);
  await expect(page.locator(".account-card:visible [role=alert]")).toContainText("Liên kết không hợp lệ");
});
