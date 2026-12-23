import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`homepage showcases are isolated and responsive at ${viewport.width}px`, async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: (data: ShareData) => { (window as typeof window & { sharedUrl?: string }).sharedUrl = data.url; return Promise.resolve(); } });
    });
    const writes: string[] = [];
    page.on("request", (request) => { if (request.method() !== "GET" && /rsvp|invitation/i.test(request.url())) writes.push(request.url()); });
    await page.goto("/");
    const sharing = page.locator("#guest-invitations:visible");
    await expect(sharing.getByRole("heading", { name: "Gửi lời mời yêu thương, chỉ với một đường link." })).toBeVisible();
    await sharing.locator("iframe").scrollIntoViewIfNeeded();
    await expect(sharing.locator("iframe")).toHaveAttribute("src", "/thumbnail/dear-love");
    await expect(sharing.frameLocator("iframe").locator(".wedding-hero")).toBeAttached();
    await sharing.getByRole("button", { name: "Sao chép link thiệp" }).click();
    await expect(sharing.getByRole("status")).toContainText("Đã sao chép");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("/demo/dear-love");
    await sharing.getByRole("button", { name: "Chia sẻ qua ứng dụng" }).click();
    expect(await page.evaluate(() => (window as typeof window & { sharedUrl?: string }).sharedUrl)).toContain("/demo/dear-love");
    await expect(sharing.getByRole("link", { name: /Mở thiệp demo/ })).toHaveAttribute("href", "/demo/dear-love");
    await expect(sharing.getByText("Thêm khách", { exact: true })).toHaveCount(0);

    const demo = page.locator("#rsvp-management:visible");
    await expect(demo.getByText("RSVP và quản lý khách mời từ gói Premium.", { exact: false })).toBeVisible();
    await demo.getByLabel("Tên khách mời").fill("Khách demo");
    await demo.getByRole("button", { name: "Gửi phản hồi demo" }).click();
    await expect(demo.getByRole("status")).toContainText("Chọn ít nhất một buổi lễ");
    await demo.getByLabel("Lễ vu quy", { exact: true }).check();
    await demo.getByLabel("Số người Lễ vu quy").fill("3");
    await demo.getByLabel("Tiệc chung vui", { exact: true }).check();
    await demo.getByLabel("Số người Tiệc chung vui").fill("2");
    await demo.getByLabel("Lời nhắn (không bắt buộc)").fill("Chúc mừng!");
    await demo.getByRole("button", { name: "Gửi phản hồi demo" }).click();
    await expect(demo.getByRole("status")).toContainText("Đã thêm");
    await expect(demo.locator(".home-rsvp-metrics")).toContainText("4");
    await expect(demo.locator(".home-rsvp-totals")).toContainText("4 người");
    await expect(demo.getByRole("progressbar", { name: "Tham dự", exact: true })).toHaveAttribute("value", "3");
    await expect(demo.getByRole("progressbar", { name: "Tham dự", exact: true })).toHaveAttribute("max", "4");
    await expect(demo.locator(".home-rsvp-recent")).toContainText("Khách demo");
    const download = page.waitForEvent("download");
    await demo.getByRole("button", { name: "Xuất CSV demo" }).click();
    const csv = (await readFile(await (await download).path())).toString("utf8");
    expect(csv).toContain('"Khách demo","Tham dự","3","0","2","Chúc mừng!"');
    await demo.getByLabel("Tên khách mời").fill("Không tham dự");
    await demo.getByRole("radio", { name: "Không tham dự", exact: true }).check();
    await demo.getByRole("button", { name: "Gửi phản hồi demo" }).click();
    await expect(demo.locator(".home-rsvp-metrics")).toContainText("5");
    await expect(demo.getByRole("progressbar", { name: "Không tham dự", exact: true })).toHaveAttribute("value", "2");
    expect(writes).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.reload();
    await expect(demo.locator(".home-rsvp-recent")).not.toContainText("Khách demo");
  });
}
