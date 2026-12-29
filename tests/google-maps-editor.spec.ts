import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { createWeddingDraft } from "../src/lib/wedding-drafts";

const pageErrors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(/https:\/\/(?:maps|www)\.google\.com\/maps/, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Map fixture</title>" }));
});
test.afterEach(({ page }) => expect(pageErrors.get(page)).toEqual([]));

for (const template of templates) test(`${template.slug}: mobile pasted maps update independently without saving a draft`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/editor/${template.slug}`);
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  const events = page.locator(".editor-app:visible .module-event-editor");
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const url = "https://www.google.com/maps/place/Flower+Garden/@21,105,12z/data=!3d10.77!4d106.69?g_st=ic&g_ep=tracking";
  const originalName = await page.getByLabel("Tên cô dâu", { exact: true }).inputValue();
  const draftsBefore = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("hy:wedding-draft:") || key === "hy:wedding-drafts:v1").map((key) => [key, localStorage.getItem(key)]));
  const workspace = page.locator(".editor-canvas-scroll");
  await expect(preview.locator(".venue-event").first()).toBeAttached();
  await workspace.evaluate((element) => { element.scrollTop = 300; });
  const scrollBefore = await workspace.evaluate((element) => element.scrollTop);
  const frame = await page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').elementHandle();
  const untouched = await events.nth(1).getByLabel("Tên địa điểm").inputValue();
  await events.first().getByLabel("Liên kết Google Maps").evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, `\ufeffFlower Garden\n\u200b${url}\nShared from Google Maps`);
  await expect(events.first().getByLabel("Liên kết Google Maps")).toHaveValue(url);
  await events.first().getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(events.first().getByRole("status")).toHaveText("Đã cập nhật bản đồ");
  expect(await workspace.evaluate((element) => element.scrollTop)).toBeCloseTo(scrollBefore, 0);
  expect(await frame!.evaluate((element) => element.isConnected)).toBe(true);
  await preview.locator(".venue-event").first().scrollIntoViewIfNeeded();
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=10.77%2C106.69&output=embed");
  await expect(preview.locator(".venue-event").first().getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", url);
  await expect(events.nth(1).getByLabel("Tên địa điểm")).toHaveValue(untouched);
  await events.nth(1).getByLabel("Liên kết Google Maps").fill("https://maps.google.com/?q=Second+Garden&g_st=ic");
  await events.nth(1).getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(events.nth(1).getByRole("status")).toHaveText("Đã cập nhật bản đồ");
  await preview.locator(".venue-event").nth(1).scrollIntoViewIfNeeded();
  await expect(preview.locator(".venue-event").nth(1).locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Second+Garden&output=embed");
  await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue(originalName);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("hy:wedding-draft:") || key === "hy:wedding-drafts:v1").map((key) => [key, localStorage.getItem(key)]))).toEqual(draftsBefore);
  await page.reload();
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await expect(events.first().getByLabel("Liên kết Google Maps")).toHaveValue(url);
  await preview.locator(".venue-event").first().scrollIntoViewIfNeeded();
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=10.77%2C106.69&output=embed");
  await preview.locator(".venue-event").nth(1).scrollIntoViewIfNeeded();
  await expect(preview.locator(".venue-event").nth(1).locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Second+Garden&output=embed");
});

test("The Dear My Love: loading, failure, invalid input and stale responses preserve the last map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/the-dear-my-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  const event = page.locator(".editor-app:visible .module-event-editor").first();
  await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps?q=Previous");
  await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(event.getByRole("status")).toHaveText("Đã cập nhật bản đồ");
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:the-dear-my-love:v1")!).weddingEvents[0]);
  const previous = await saved();
  await event.getByLabel("Liên kết Google Maps").fill("https://evil.test/maps");
  await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(event.getByRole("alert")).toHaveText("Liên kết Google Maps không hợp lệ.");
  expect(await saved()).toEqual(previous);
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/maps/resolve", async (route) => {
    await waiting;
    await route.fulfill({ status: 400, json: { code: "resolution_failed" } }).catch(() => {});
  });
  await event.getByLabel("Liên kết Google Maps").fill("https://maps.app.goo.gl/example?g_st=ic");
  await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(event.getByRole("button", { name: "Đang cập nhật bản đồ...", exact: true })).toBeDisabled();
  await expect(event.getByRole("status")).toHaveText("Đang cập nhật bản đồ...");
  release();
  await expect(event.getByRole("alert")).toHaveText("Không thể tải bản đồ từ liên kết này. Vui lòng kiểm tra và thử lại.");
  expect(await saved()).toEqual(previous);
  await page.unroute("**/api/maps/resolve");
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  await page.route("**/api/maps/resolve", async (route) => {
    await pending;
    await route.fulfill({ json: { embedUrl: "https://maps.google.com/maps?q=Stale&output=embed" } }).catch(() => {});
  });
  await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(event.getByRole("button", { name: "Đang cập nhật bản đồ...", exact: true })).toBeDisabled();
  await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps?q=New");
  finish();
  expect(await saved()).toEqual(previous);
});

test("map API returns normalized destinations and localized invalid URL errors", async ({ request }) => {
  const url = "https://www.google.com/maps/dir/?api=1&origin=Hanoi&destination=10.77,106.69&g_st=ic";
  const result = await request.post("/api/maps/resolve", { data: { url: `Garden\n${url}` } });
  expect(result.ok()).toBe(true);
  expect(await result.json()).toMatchObject({ mapsUrl: url, resolvedMapsUrl: new URL(url).href, latitude: 10.77, longitude: 106.69, embedUrl: "https://maps.google.com/maps?q=10.77%2C106.69&output=embed" });
  const invalid = await request.post("/api/maps/resolve", { data: { url: "https://localhost/maps" } });
  expect(invalid.status()).toBe(400);
  expect(await invalid.json()).toMatchObject({ code: "invalid_url", error: "Liên kết Google Maps không hợp lệ." });
});

for (const width of [390, 1440]) test(`The Dear My Love: latest input resolves an iOS short link at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto("/editor/the-dear-my-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  const event = page.locator(".editor-app:visible .module-event-editor").first();
  const short = "https://maps.app.goo.gl/Abc123?g_st=ic&g_ep=tracking";
  const resolved = "https://www.google.com/maps/place/Correct/data=!3d10.77!4d106.69";
  await page.route("**/api/maps/resolve", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ url: short });
    await route.fulfill({ json: { mapsUrl: short, resolvedMapsUrl: resolved, latitude: 10.77, longitude: 106.69, embedUrl: "https://maps.google.com/maps?q=10.77%2C106.69&output=embed" } });
  });
  await event.getByLabel("Liên kết Google Maps").evaluate((element, url) => {
    (element as HTMLInputElement).value = url;
    element.closest("form")!.querySelector<HTMLButtonElement>('button[type="button"]')!.click();
  }, short);
  await expect(event.getByRole("status")).toHaveText("Đã cập nhật bản đồ");
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await preview.locator(".venue-event").first().scrollIntoViewIfNeeded();
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=10.77%2C106.69&output=embed");
  await expect(preview.locator(".venue-event").first().getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", resolved);
  await expect(event.getByLabel("Liên kết Google Maps")).toHaveValue(short);
});

test("The Dear My Love: updating an existing local invitation does not save its draft record", async ({ page }) => {
  const template = templates.find((item) => item.slug === "the-dear-my-love")!;
  const entries = new Map<string, string>();
  const record = createWeddingDraft(template, { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) });
  await page.addInitScript((entries) => {
    for (const [key, value] of entries) if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, [...entries]);
  await page.goto(`/editor/${record.id}`);
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  const event = page.locator(".editor-app:visible .module-event-editor").first();
  const draftKey = `hy:wedding-draft:${record.id}:v1`;
  const draftBefore = await page.evaluate((key) => localStorage.getItem(key), draftKey);
  await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps?q=Existing+Invitation");
  await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(event.getByRole("status")).toHaveText("Đã cập nhật bản đồ");
  expect(await page.evaluate((key) => localStorage.getItem(key), draftKey)).toBe(draftBefore);
  await page.goto("/");
  await page.goto(`/editor/${record.id}`);
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await preview.locator(".venue-event").first().scrollIntoViewIfNeeded();
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Existing+Invitation&output=embed");
});

test("The Dear My Love: map feedback is localized in English", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto("/editor/the-dear-my-love");
  await page.getByRole("navigation", { name: "Design tools" }).getByRole("button", { name: "Details", exact: true }).click();
  const event = page.locator(".editor-app:visible .module-event-editor").first();
  const input = event.locator('input[inputmode="url"]');
  await input.fill("https://evil.test/maps");
  await event.getByRole("button", { name: "Update map", exact: true }).click();
  await expect(event.getByRole("alert")).toHaveText("Invalid Google Maps link.");
  await input.fill("https://www.google.com/maps?q=English");
  await event.getByRole("button", { name: "Update map", exact: true }).click();
  await expect(event.getByRole("status")).toHaveText("Map updated successfully");
});
