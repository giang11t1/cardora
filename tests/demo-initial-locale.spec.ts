import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";

async function setApplicationLocale(page: Page, locale: "vi" | "en") {
  await page.evaluate((value) => {
    localStorage.setItem("cardora:application-locale", value);
    document.cookie = `cardora_locale=${value}; Path=/; SameSite=Lax`;
    window.dispatchEvent(new Event("cardora-app-locale"));
  }, locale);
}

async function expectOpening(page: Page, locale: "vi" | "en") {
  const root = page.locator(".invitation-theme");
  await expect(root).toHaveAttribute("lang", locale);
  const switcher = page.getByRole("group", { name: "Invitation language" });
  await expect(switcher.getByRole("button", { name: locale === "en" ? "English" : "Vietnamese" })).toHaveAttribute("aria-pressed", "true");
  const opening = page.locator(".wedding-opening");
  await expect(opening).toContainText(locale === "en" ? "You are warmly invited" : "Trân trọng kính mời");
  await expect(opening.locator(".opening-letter > p").last()).toContainText(/\d{2}\/\d{2}\/\d{4}/);
  await expect(opening.getByRole("button", { name: locale === "en" ? "Open invitation" : "Mở thiệp cưới", exact: true })).toBeVisible();
  await expect(page.locator(".demo-publish-button, .publishing-dialog")).toHaveCount(0);
}

for (const width of [390, 1440]) for (const locale of ["vi", "en"] as const) {
  test(`all demos and editor previews initialize ${locale} at ${width}px`, async ({ page }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await setApplicationLocale(page, locale);
    for (const template of templates) {
      await page.goto(`/demo/${template.slug}?readOnly=true`);
      await expectOpening(page, locale);
      await expect(page.locator(".opening-letter > p").last()).toHaveText(locale === "en" ? "12/18/2027" : "18/12/2027");
      await page.getByRole("button", { name: locale === "en" ? "Open invitation" : "Mở thiệp cưới", exact: true }).click();
      await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", locale);

      await page.goto(`/editor/${template.slug}`);
      const [preview] = await Promise.all([
        page.waitForEvent("popup"),
        page.getByRole("link", { name: locale === "en" ? "Preview" : "Xem trước", exact: true }).click(),
      ]);
      await expectOpening(preview, locale);
      await preview.getByRole("button", { name: locale === "en" ? "Open invitation" : "Mở thiệp cưới", exact: true }).click();
      await expect(preview.locator(".invitation-theme")).toHaveAttribute("lang", locale);
      await preview.close();
    }
  });
}

for (const locale of ["vi", "en"] as const) test(`homepage ${locale} navigation initializes the demo`, async ({ page }) => {
  await page.goto("/");
  await setApplicationLocale(page, locale);
  await page.getByRole("link", { name: locale === "en" ? "Open demo invitation" : "Mở thiệp demo", exact: true }).click();
  await expectOpening(page, locale);
});

test("preview language is independent and reopening uses the current editor language", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await setApplicationLocale(page, "en");
  const openPreview = async () => {
    const [preview] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Preview", exact: true }).click()]);
    return preview;
  };
  let preview = await openPreview();
  await expectOpening(preview, "en");
  await preview.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "Vietnamese" }).click();
  await expect(preview.locator(".invitation-theme")).toHaveAttribute("lang", "vi");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(await page.evaluate(() => localStorage.getItem("cardora:application-locale"))).toBe("en");
  await preview.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await preview.locator(".demo-toolbar .demo-back").click();
  await expect(preview.locator("html")).toHaveAttribute("lang", "en");
  await expect(preview.getByRole("link", { name: "Preview", exact: true })).toBeVisible();
  await preview.close();
  preview = await openPreview();
  await expectOpening(preview, "en");
  await setApplicationLocale(page, "vi");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(preview.locator(".invitation-theme")).toHaveAttribute("lang", "en");
  await preview.close();
  const [next] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Xem trước", exact: true }).click()]);
  await expectOpening(next, "vi");
  await next.close();
});

test("the server does not render a Vietnamese opening before locale hydration", async ({ request }) => {
  const response = await request.get("/demo/dear-love?readOnly=true", { headers: { Cookie: "cardora_locale=en" } });
  expect(response.ok()).toBe(true);
  const html = await response.text();
  expect(html).not.toContain('class="wedding-opening ');
  expect(html).not.toContain("Đang mở lời mời…");
});
