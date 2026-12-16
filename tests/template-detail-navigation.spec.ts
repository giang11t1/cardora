import { expect, test, type Page } from "@playwright/test";
import { observeAudio } from "./wedding-music-fixture";

async function relatedImages(page: Page) {
  const cards = page.locator(".detail-page:visible .related-templates .template-card");
  await expect(cards).toHaveCount(8);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator(".photo-fallback")).toHaveCount(0);
    await expect.poll(() => card.locator("img").evaluateAll((images) =>
      images.length > 0 && images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0),
    )).toBe(true);
  }
}

for (const returnMethod of ["editor", "history"] as const) {
  test(`detail survives three ${returnMethod} return cycles`, async ({ page }) => {
    test.setTimeout(120000);
    await page.addInitScript(observeAudio);
    await page.goto("/templates/the-eternity");
    for (let cycle = 0; cycle < 3; cycle++) {
      const create = page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" });
      await expect(create).toBeEnabled();
      await create.click();
      await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
      await expect(page.locator(".editor-app:visible")).toBeVisible();
      const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
      const music = frame.locator(".wedding-music-toggle");
      await expect(music).toHaveAttribute("aria-busy", "false");
      if (await music.getAttribute("aria-pressed") !== "true") await music.evaluate((button: HTMLButtonElement) => button.click());
      await expect.poll(() => page.evaluate(() => {
        const iframe = document.querySelector<HTMLIFrameElement>('.editor-app:not([hidden]) iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
        return window.musicTestAudio!.some((audio) => audio.ownerDocument.defaultView === iframe?.contentWindow && !audio.paused);
      })).toBe(true);
      if (returnMethod === "editor") await page.getByRole("link", { name: "Về chi tiết mẫu" }).click();
      else await page.goBack();
      await expect(page).toHaveURL("/templates/the-eternity");
      await expect(create).toBeEnabled();
      await relatedImages(page);
      await expect.poll(() => page.evaluate(() => window.musicTestAudio!.filter((audio) =>
        audio.ownerDocument.defaultView?.location.pathname.startsWith("/demo/") &&
        new URLSearchParams(audio.ownerDocument.defaultView.location.search).get("editorPreview") === "true" && !audio.paused,
      ).length)).toBe(0);
    }

    await page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" }).click();
    await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
    await page.getByRole("link", { name: "Cardora — trang chủ", exact: true }).click();
    await expect(page).toHaveURL("/");
    const cards = page.locator(".template-card:visible");
    await expect(cards.first()).toBeVisible();
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      await expect.poll(() => card.locator("img").evaluateAll((images) =>
        images.length > 0 && images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0),
      )).toBe(true);
    }
  });
}

test("a failed related thumbnail retries after returning from the editor", async ({ page }) => {
  let blocked = true;
  await page.route("**/_next/image**", (route) => {
    const url = new URL(route.request().url());
    if (blocked && url.searchParams.get("url") === "/images/flowers.jpg") return route.fulfill({ status: 503, body: "Temporary failure" });
    return route.continue();
  });
  await page.goto("/templates/the-eternity");
  const card = page.locator(".detail-page:visible .related-templates .template-card").first();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".photo-fallback")).toBeVisible();
  blocked = false;
  await page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" }).click();
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
  await page.goBack();
  await expect(page).toHaveURL("/templates/the-eternity");
  await relatedImages(page);
});

test("creation errors can be retried and simultaneous clicks create only one draft", async ({ page }) => {
  await page.goto("/templates/hy-su");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("hy:wedding-draft:")) {
        Storage.prototype.setItem = original;
        throw new Error("storage unavailable");
      }
      return original.call(this, key, value);
    };
  });
  const create = page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" });
  await create.click();
  await expect(page.locator(".detail-actions:visible").getByRole("alert")).toContainText("Không tạo được bản nháp");
  await expect(create).toBeEnabled();
  await page.locator(".detail-actions:visible button").evaluate((element: HTMLButtonElement) => { element.click(); element.click(); });
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("hy:wedding-draft:")).length)).toBe(1);
});
