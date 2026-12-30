import { expect, test, type Page } from "@playwright/test";
import { defaultReunionContent, reunionDraftKey } from "../src/lib/reunion-content";
import { defaultMusicSettings } from "../src/lib/wedding-audio";

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const frame = 'iframe[title="Xem trước thiệp họp lớp"]';
const placeUrl = "https://www.google.com/maps/place/School/data=!3d21.03!4d105.85";
const embed = "https://maps.google.com/maps?q=21.03%2C105.85&output=embed";
const shortUrl = "https://maps.app.goo.gl/ReunionSchool";
const shortEmbed = "https://maps.google.com/maps?q=Reunion+School&output=embed";

async function seed(page: Page) {
  const content = defaultReunionContent();
  content.locations.push({ ...content.locations[0], id: "dinner", name: "Tiệc họp lớp", address: "25 Tràng Tiền, Hà Nội", mapsUrl: "" });
  await page.addInitScript(({ key, draft }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(draft));
  }, { key: reunionDraftKey(id), draft: { version: 1, id, templateSlug: "the-reunion", title: "Họp lớp",
    content, themeVariant: "school", music: defaultMusicSettings } });
}

async function maps(page: Page) {
  await page.route(/https:\/\/(?:maps|www)\.google\.com\/maps/, (route) => route.fulfill({ contentType: "text/html", body: "<title>Google map fixture</title>" }));
}

async function open(page: Page) {
  await seed(page);
  await maps(page);
  await page.goto(`/editor/${id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
}

async function saved(page: Page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).content.locations, reunionDraftKey(id));
}

for (const width of [1440, 390]) {
  test(`Reunion maps update independently and survive save/reload/demo at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 932 });
    await open(page);
    const inputs = page.getByLabel("Liên kết Google Maps", { exact: true });
    const venues = page.frameLocator(frame).locator("[data-reunion-location-id]");
    await expect(venues).toHaveCount(2);
    await venues.first().scrollIntoViewIfNeeded();
    await expect(venues.first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=H%C3%A0+N%E1%BB%99i&output=embed");
    const initialIframe = await page.locator(frame).elementHandle();
    let navigations = 0;
    page.on("framenavigated", (child) => { if (child.url().includes("/demo/the-reunion")) navigations++; });
    await inputs.first().fill(placeUrl);
    await venues.first().scrollIntoViewIfNeeded();
    await expect(venues.first().locator("iframe")).toHaveAttribute("src", embed);
    await expect(venues.first().getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", placeUrl);
    await page.route("**/api/maps/resolve", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ url: shortUrl });
      await route.fulfill({ json: { embedUrl: shortEmbed, resolvedMapsUrl: "https://www.google.com/maps?q=Reunion+School" } });
    });
    await inputs.nth(1).evaluate((element, url) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", `Trường xưa\n${url}\nShared from Google Maps`);
      element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
    }, shortUrl);
    await expect(inputs.nth(1)).toHaveValue(shortUrl);
    await venues.nth(1).scrollIntoViewIfNeeded();
    await expect(venues.nth(1).locator("iframe")).toHaveAttribute("src", shortEmbed);
    expect(navigations).toBe(0);
    expect(await initialIframe!.evaluate((element) => element.isConnected)).toBe(true);
    await expect(venues.first().locator("iframe")).toHaveAttribute("src", embed);
    const save = page.getByRole("button", { name: "Lưu bản nháp", exact: true }).filter({ visible: true });
    if (width < 768) await page.getByLabel("Thao tác khác", { exact: true }).click();
    await save.click();
    await expect.poll(() => saved(page)).toMatchObject([{ mapsUrl: placeUrl, embedUrl: embed, mapSource: placeUrl }, { mapsUrl: shortUrl, embedUrl: shortEmbed, mapSource: shortUrl }]);
    await page.reload();
    const reloaded = page.frameLocator(frame).locator("[data-reunion-location-id]");
    for (const [index, src] of [embed, shortEmbed].entries()) {
      await reloaded.nth(index).scrollIntoViewIfNeeded();
      await expect(reloaded.nth(index).locator("iframe")).toHaveAttribute("src", src);
    }
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.locator(".publishing-plan.selected")).toContainText("Basic");
    await page.getByRole("button", { name: "Đóng", exact: true }).click();
    const demo = await page.context().newPage();
    await maps(demo);
    await demo.goto(`/demo/the-reunion?draft=${id}`);
    await demo.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
    for (const [index, src] of [embed, shortEmbed].entries()) {
      const venue = demo.locator("[data-reunion-location-id]").nth(index);
      await venue.scrollIntoViewIfNeeded();
      await expect(venue.locator("iframe")).toHaveAttribute("src", src);
      await expect(venue.locator("iframe")).toHaveCSS("pointer-events", "none");
      await venue.getByRole("button", { name: "Bật tương tác bản đồ", exact: true }).click();
      await expect(venue.locator("iframe")).toHaveCSS("pointer-events", "auto");
      await venue.getByRole("button", { name: "Khóa bản đồ để cuộn thiệp", exact: true }).click();
      await expect(venue.getByRole("button", { name: "Sao chép địa chỉ", exact: true })).toBeVisible();
      const map = venue.locator(".venue-map");
      const geometry = await map.evaluate((element) => ({ width: element.clientWidth, overflow: element.scrollWidth > element.clientWidth, radius: getComputedStyle(element).borderRadius }));
      expect(geometry.overflow).toBe(false);
      expect(geometry.radius).toBe("14px");
    }
    await demo.close();
  });
}

test("address changes, invalid input errors, resolver failures and stale responses are handled safely", async ({ page }) => {
  await open(page);
  const inputs = page.getByLabel("Liên kết Google Maps", { exact: true });
  const venue = page.frameLocator(frame).locator("[data-reunion-location-id]").first();
  await inputs.first().fill(placeUrl);
  await venue.scrollIntoViewIfNeeded();
  await expect(venue.locator("iframe")).toHaveAttribute("src", embed);
  await inputs.first().fill("https://example.com/unsafe");
  await expect(page.locator(".editor-panel-content").getByRole("alert")).toContainText("Liên kết Google Maps không hợp lệ.");
  await expect(venue.locator("iframe")).toHaveAttribute("src", embed);
  await expect(venue.getByRole("link", { name: "Chỉ đường Google Maps" })).not.toHaveAttribute("href", "https://example.com/unsafe");
  await inputs.first().fill("");
  await page.getByLabel("Địa chỉ", { exact: true }).first().fill("12 Nguyễn Huệ, Hồ Chí Minh");
  const addressEmbed = "https://maps.google.com/maps?q=12+Nguy%E1%BB%85n+Hu%E1%BB%87%2C+H%E1%BB%93+Ch%C3%AD+Minh&output=embed";
  await venue.scrollIntoViewIfNeeded();
  await expect(venue.locator("iframe")).toHaveAttribute("src", addressEmbed);
  await page.route("**/api/maps/resolve", (route) => route.fulfill({ status: 400, json: { error: "resolution_failed" } }));
  await inputs.first().fill(shortUrl);
  await expect(page.locator(".editor-panel-content").getByRole("alert")).toContainText("Không thể tải bản đồ");
  await expect(venue.locator("iframe")).toHaveCount(0);
  await page.unroute("**/api/maps/resolve");
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/maps/resolve", async (route) => {
    await waiting;
    await route.fulfill({ json: { embedUrl: shortEmbed, resolvedMapsUrl: "https://www.google.com/maps?q=Old" } });
  });
  await page.locator(".editor-panel-content").getByRole("button", { name: "Thử tải lại bản đồ", exact: true }).click();
  await expect(page.locator(".editor-panel-content").getByRole("status").filter({ hasText: "Đang cập nhật bản đồ" })).toBeVisible();
  await inputs.first().fill(placeUrl);
  release();
  await venue.scrollIntoViewIfNeeded();
  await expect(venue.locator("iframe")).toHaveAttribute("src", embed);
  await page.waitForTimeout(400);
  await expect(venue.locator("iframe")).toHaveAttribute("src", embed);
});

test("legacy demo venues resolve standard links and addresses without editor-only settings", async ({ page }) => {
  await seed(page);
  await maps(page);
  await page.goto(`/demo/the-reunion?draft=${id}`);
  await page.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).click();
  const venues = page.locator("[data-reunion-location-id]");
  for (const venue of await venues.all()) {
    await venue.scrollIntoViewIfNeeded();
    await expect(venue.locator("iframe")).toHaveAttribute("src", /output=embed/);
    await expect(venue.getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", /google.com\/maps\/dir/);
  }
});

test.describe("iPhone map interaction", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("touch can activate and lock maps while preserving the address buttons", async ({ page }) => {
    await seed(page); await maps(page);
    await page.goto(`/demo/the-reunion?draft=${id}`);
    await page.getByRole("button", { name: "Mở thiệp họp lớp", exact: true }).tap();
    const venue = page.locator("[data-reunion-location-id]").first();
    await venue.scrollIntoViewIfNeeded();
    await expect(venue.locator("iframe")).toHaveAttribute("src", /output=embed/);
    await expect(venue.locator("iframe")).toHaveCSS("pointer-events", "none");
    await venue.getByRole("button", { name: "Bật tương tác bản đồ", exact: true }).tap();
    await expect(venue.locator("iframe")).toHaveCSS("pointer-events", "auto");
    await venue.getByRole("button", { name: "Khóa bản đồ để cuộn thiệp", exact: true }).tap();
    await expect(venue.locator("iframe")).toHaveCSS("pointer-events", "none");
    await venue.getByRole("button", { name: "Sao chép địa chỉ", exact: true }).tap();
    await expect(page.getByRole("status").filter({ hasText: /sao chép địa chỉ/i })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});
