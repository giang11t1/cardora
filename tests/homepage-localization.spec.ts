import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function setLanguage(page: Page, language: "English" | "Tiếng Việt") {
  const switcher = page.locator(".site-header:visible .header-language");
  await switcher.locator(".header-language-trigger").click();
  await switcher.getByRole("button", { name: language, exact: true }).click();
}

for (const width of [390, 1440]) test(`homepage sections switch languages without losing demo state at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/");
  const editor = page.locator("#atelier:visible");
  await expect(async () => {
    await editor.getByRole("button", { name: "Lời mời", exact: true }).click();
    await expect(editor.locator("textarea")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await editor.locator("textarea").fill("My custom invitation");
  const rsvp = page.locator("#rsvp-management:visible");
  await rsvp.getByLabel("Tên khách mời").fill("Sample Guest");
  await rsvp.getByLabel("Lời nhắn (không bắt buộc)").fill("Custom message");
  await rsvp.getByLabel("Lễ vu quy", { exact: true }).check();
  await setLanguage(page, "English");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".studio-hero-copy:visible h1")).toContainText("The day we become one");
  await expect(page.locator("#collection:visible").getByRole("button", { name: "Traditional", exact: true })).toBeVisible();
  await expect(page.locator(".template-card:visible").first().locator(".template-meta")).toContainText("Traditional");
  await expect(page.locator(".template-card:visible").first().locator(".template-price")).toContainText("₫");
  await expect(page.locator("#about:visible")).toContainText("A favorite choice");
  await expect(page.locator("#how-it-works:visible")).toContainText("Three little steps. One big day.");
  await expect(editor).toContainText("Open the full editor");
  await expect(editor.locator("textarea")).toHaveValue("My custom invitation");
  await expect(editor.getByRole("button", { name: "Save design" })).toBeVisible();
  await expect(page.locator("#guest-invitations:visible")).toContainText("Demo invitation link");
  await expect(rsvp.getByLabel("Guest name")).toHaveValue("Sample Guest");
  await expect(rsvp.getByLabel("Message (optional)")).toHaveValue("Custom message");
  await expect(rsvp.getByLabel("Bride's ceremony", { exact: true })).toBeChecked();
  await expect(rsvp).toContainText("Recent responses");
  await expect(page.locator("#features:visible")).toContainText("Everything for an unforgettable day");
  await expect(page.locator("#pricing:visible")).toContainText("Photo album");
  const partner = page.locator("#partner:visible");
  await expect(partner).toContainText("Create joyful celebrations together with Cardora.");
  await expect(partner).toContainText("Cardora will respond to withdrawal requests within 48 hours.");
  await expect(partner.getByRole("link", { name: "Become a partner" })).toHaveAttribute("href", "/partner-start");
  await expect(rsvp.getByRole("progressbar", { name: "Attending", exact: true })).toBeVisible();
  await expect(page.locator("#faq:visible")).toContainText("Do I need to sign up");
  await expect(page.locator(".studio-final-cta:visible")).toContainText("Your most beautiful day awaits.");
  await expect(page.locator(".site-footer:visible")).toContainText("Explore");
  await setLanguage(page, "Tiếng Việt");
  await expect(page.locator("#about:visible")).toContainText("Lựa chọn được yêu thích");
  await expect(page.locator("#how-it-works:visible")).toContainText("Ba bước nhỏ. Một ngày thật lớn.");
  await expect(page.locator("#features:visible")).toContainText("Đủ đầy cho một ngày đáng nhớ");
  await expect(page.locator("#pricing:visible")).toContainText("Thử miễn phí, chọn khi sẵn sàng");
  await expect(partner).toContainText("Cùng Cardora tạo nên những ngày vui.");
  await expect(page.locator("#faq:visible")).toContainText("Tạo thiệp miễn phí có cần đăng ký không?");
  await expect(page.locator(".studio-final-cta:visible")).toContainText("Ngày đẹp nhất, đang chờ.");
  await expect(editor.locator("textarea")).toHaveValue("My custom invitation");
  await expect(rsvp.getByLabel("Tên khách mời")).toHaveValue("Sample Guest");
  await expect(rsvp.getByLabel("Lễ vu quy", { exact: true })).toBeChecked();
  await setLanguage(page, "English");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("#guest-invitations:visible")).toContainText("Demo invitation link");
});

test("RSVP feedback and CSV headers follow the application language without translating guest messages", async ({ page }) => {
  await page.goto("/");
  await setLanguage(page, "English");
  const rsvp = page.locator("#rsvp-management:visible");
  await rsvp.getByLabel("Guest name").fill("Sample Guest");
  await rsvp.getByLabel("Message (optional)").fill("Hẹn gặp hai bạn!");
  await rsvp.getByRole("button", { name: "Send demo response" }).click();
  await expect(rsvp.getByRole("status")).toHaveText("Choose at least one ceremony.");
  await rsvp.getByLabel("Bride's ceremony", { exact: true }).check();
  await rsvp.getByRole("button", { name: "Send demo response" }).click();
  await expect(rsvp.getByRole("status")).toHaveText("Response added to the demo.");
  await expect(rsvp.locator(".home-rsvp-recent").first()).toContainText("Hẹn gặp hai bạn!");
  const downloadPromise = page.waitForEvent("download");
  await rsvp.getByRole("button", { name: "Export demo CSV" }).click();
  const download = await downloadPromise;
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toContain('"Guest name","Responses","Number of guests: Bride\'s ceremony"');
  expect(csv).toContain('"Message"');
  expect(csv).toContain('"Sample Guest","Attending"');
  expect(csv).toContain('"Hẹn gặp hai bạn!"');
  await setLanguage(page, "Tiếng Việt");
  await expect(rsvp.locator(".home-rsvp-recent").first()).toContainText("Hẹn gặp hai bạn!");
});

test("homepage preview localizes sample content while standalone invitations remain independent", async ({ page }) => {
  await page.goto("/");
  await setLanguage(page, "English");
  await page.getByRole("button", { name: "Preview design Dear Love", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Preview invitation design" })).toBeVisible();
  await expect(dialog).toContainText("As gentle as a handwritten letter");
  const frame = dialog.frameLocator("iframe");
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("lang", "en");
  await expect(frame.locator('[data-text-id="hero.headline"]')).toHaveText("Together is home.");
  await dialog.getByRole("button", { name: "Close preview" }).click();
  await page.goto("/demo/dear-love");
  const language = page.getByRole("group", { name: "Invitation language" });
  await expect(language.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  await language.getByRole("button", { name: "Vietnamese" }).click();
  await expect(language.getByRole("button", { name: "Vietnamese" })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("cardora:application-locale"))).toBe("en");
});
