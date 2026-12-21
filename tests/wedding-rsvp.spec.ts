import { expect, test, type Locator } from "@playwright/test";
import { templates } from "../src/lib/catalog";

async function expectSharedRsvpForm(form: Locator) {
  await expect(form.getByRole("textbox", { name: "Họ và tên" })).toBeVisible();
  await expect(form.getByLabel("Phản hồi")).toBeVisible();
  await expect(form.getByLabel("Khách mời của")).toBeVisible();
  await expect(form.getByLabel("Số người tham dự (bao gồm bạn)")).toHaveAttribute("max", "5");
  await expect(form.getByLabel("Số điện thoại")).toHaveCount(0);
  await expect(form.getByLabel("Email")).toHaveCount(0);
  await expect(form.getByRole("checkbox")).toHaveCount(0);
  await expect(form.getByRole("textbox", { name: "Lời nhắn tới cô dâu chú rể" })).toHaveCount(0);
}

test("demo RSVP uses the shared fields, respects maxGuests and stays local", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const form = page.locator("#rsvp");
  await expectSharedRsvpForm(form);
  let realWrites = 0;
  page.on("request", (request) => { if (/\/api\/rsvp|\/rest\/v1\/invitation_rsvps/.test(request.url())) realWrites++; });

  await form.getByRole("textbox", { name: "Họ và tên" }).fill("Mai Anh");
  await form.getByLabel("Khách mời của").selectOption("bride");
  await form.getByLabel("Số người tham dự (bao gồm bạn)").fill("5");
  await form.getByRole("button", { name: "Gửi lời hồi đáp" }).click();
  await expect(form.getByRole("status")).toContainText("Đã lưu phản hồi thử nghiệm");

  await form.getByRole("textbox", { name: "Họ và tên" }).fill("Lan");
  await form.locator("select").nth(0).selectOption("no");
  await expect(form.getByLabel("Số người tham dự (bao gồm bạn)")).toHaveCount(0);
  await form.getByLabel("Khách mời của").selectOption("groom");
  await form.getByRole("textbox", { name: "Họ và tên" }).press("Enter");
  await expect(form.getByRole("status")).toContainText("Đã lưu phản hồi thử nghiệm");

  const entries = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.endsWith(":rsvp:v2")).flatMap(([, value]) => JSON.parse(value)));
  expect(entries).toHaveLength(2);
  expect(entries[0]).toMatchObject({ fullName: "Mai Anh", attending: true, attendeeCount: 5, guestSide: "bride" });
  expect(entries[1]).toMatchObject({ fullName: "Lan", attending: false, attendeeCount: 0, guestSide: "groom" });
  expect(realWrites).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("editor preview also uses the shared local-only RSVP form", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/editor/dear-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: "Xác nhận tham dự" }).check();
  const editor = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  const form = editor.locator("#rsvp");
  await expectSharedRsvpForm(form);
  await form.getByRole("textbox", { name: "Họ và tên" }).fill("Editor guest");
  await form.locator("form.wedding-form").evaluate((element) => (element as HTMLFormElement).requestSubmit());
  await expect(form.getByRole("status")).toContainText("Đã lưu phản hồi thử nghiệm");
  expect(requests.some((url) => /\/api\/rsvp|\/rest\/v1\/invitation_rsvps/.test(url))).toBe(false);
});

test("all template demos use the shared default RSVP fields", async ({ page }) => {
  for (const template of templates) {
    await page.goto(`/demo/${template.slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    await expectSharedRsvpForm(page.locator("#rsvp"));
  }
});
