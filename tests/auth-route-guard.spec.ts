import { expect, test } from "@playwright/test";

test("forged session cookies cannot unlock protected routes", async ({ page, context, baseURL }) => {
  const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:3197").hostname.split(".")[0];
  await context.addCookies([{
    name: `sb-${project}-auth-token`,
    value: "eyJhbGciOiJub25lIn0.eyJzdWIiOiJvdGhlci11c2VyIn0.",
    url: baseURL!,
  }]);
  for (const route of ["/thiep-cua-toi", "/tai-khoan", "/dat-lai-mat-khau"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/dang-nhap/);
    await expect(page.locator(".account-card:visible h1")).toHaveText("Đăng nhập");
  }
});
