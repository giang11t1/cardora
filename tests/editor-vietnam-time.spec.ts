import { expect, test } from "@playwright/test";
import { defaultPresentation } from "../src/lib/wedding-document";
import { mockWedding } from "../src/lib/wedding";

for (const timezoneId of ["America/Los_Angeles", "Europe/Paris", "Asia/Tokyo"]) {
  for (const width of [390, 1440]) test(`Vietnam inputs preserve legacy instants and save UTC+7 in ${timezoneId} at ${width}px`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ timezoneId, viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const initial = { ...defaultPresentation("dear-love"), weddingDate: "2028-02-09T17:30:45.000Z",
      calendarSettings: { ...defaultPresentation("dear-love").calendarSettings, timezone: "America/New_York" },
      weddingEvents: mockWedding.events.map((event, index) => ({ ...event, timezone: index === 0 ? "Europe/Paris" : "America/New_York", date: "2028-03-01T15:30:45.000Z" })) };
    await page.addInitScript((value) => {
      if (!localStorage.getItem("hy:presentation:dear-love:v1")) localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(value));
    }, initial);
    await page.goto(`${baseURL}/editor/dear-love`);
    const info = () => page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!));
    await info();
    await expect(page.getByLabel("Múi giờ lịch")).toHaveCount(0);
    await expect(page.getByLabel("Múi giờ buổi lễ")).toHaveCount(0);
    await expect(page.getByLabel("Ngày giờ cưới chính")).toHaveValue("2028-02-10T00:30");
    const event = page.locator(".module-event-editor").first();
    await expect(event.getByLabel("Ngày giờ buổi lễ")).toHaveValue("2028-03-01T22:30");
    expect((await stored()).weddingDate).toBe(initial.weddingDate);
    await page.getByRole("button", { name: "Lưu ngày cưới", exact: true }).click();
    await event.getByLabel("Tên địa điểm").fill("Địa điểm đã sửa");
    await event.getByRole("button", { name: "Lưu buổi lễ", exact: true }).click();
    let saved = await stored();
    expect(saved.weddingDate).toBe(initial.weddingDate);
    expect(saved.calendarSettings.timezone).toBe("America/New_York");
    expect(saved.weddingEvents[0]).toMatchObject({ date: initial.weddingEvents[0].date, timezone: "Europe/Paris", venue: "Địa điểm đã sửa" });
    await page.route("**/api/maps/resolve", (route) => route.fulfill({ json: { embedUrl: "https://maps.google.com/maps?q=Venue&output=embed" } }));
    await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/Venue");
    await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
    await expect(event.getByRole("status")).toContainText("Đã cập nhật bản đồ");
    expect((await stored()).weddingEvents[0]).toMatchObject({ date: initial.weddingEvents[0].date, timezone: "Europe/Paris" });
    const secondBefore = saved.weddingEvents[1];
    await page.getByLabel("Ngày giờ cưới chính").fill("2028-04-21T17:00");
    await page.getByRole("button", { name: "Lưu ngày cưới", exact: true }).click();
    await event.getByLabel("Ngày giờ buổi lễ").fill("2028-03-26T02:30");
    await event.getByRole("button", { name: "Lưu buổi lễ", exact: true }).click();
    saved = await stored();
    expect(saved.weddingDate).toBe("2028-04-21T10:00:00.000Z");
    expect(saved.calendarSettings.timezone).toBe("Asia/Ho_Chi_Minh");
    expect(saved.weddingEvents[0]).toMatchObject({ date: "2028-03-25T19:30:00.000Z", timezone: "Asia/Ho_Chi_Minh" });
    expect(saved.weddingEvents[1]).toEqual(secondBefore);
    await page.getByRole("button", { name: "Thêm sự kiện", exact: true }).click();
    expect((await stored()).weddingEvents.at(-1)).toMatchObject({ date: saved.weddingDate, timezone: "Asia/Ho_Chi_Minh" });
    await page.reload();
    await info();
    await expect(page.getByLabel("Ngày giờ cưới chính")).toHaveValue("2028-04-21T17:00");
    await expect(event.getByLabel("Ngày giờ buổi lễ")).toHaveValue("2028-03-26T02:30");
    const preview = await context.newPage();
    await preview.goto(`${baseURL}/demo/dear-love?autoPreview=true`);
    await preview.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(preview.locator('[data-text-id="hero.date"]')).toContainText("21");
    expect((await stored()).weddingEvents[0].date).toBe("2028-03-25T19:30:00.000Z");
    await context.close();
  });
}
