import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { createWeddingDraft } from "../src/lib/wedding-drafts";
import { defaultPresentation } from "../src/lib/wedding-document";
import { mockWedding } from "../src/lib/wedding";
import { createArtwork } from "../src/lib/atelier";

const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const found: string[] = []; errors.set(page, found);
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") found.push(message.text()); });
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

for (const template of templates) test(`${template.slug}: information and utilities have separate controls`, async ({ page }) => {
  await page.goto(`/editor/${template.slug}`);
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  const information = page.locator(".editor-section");
  await expect(information.getByRole("group", { name: "Nội dung hiển thị" })).toHaveCount(0);
  await expect(information.getByLabel("Tên cô dâu", { exact: true })).toBeVisible();
  await expect(information.getByLabel("Ngày giờ cưới chính")).toHaveCount(1);
  await expect(information.getByLabel("Múi giờ lịch")).toHaveCount(1);
  await expect(information.locator(".module-event-editor")).toHaveCount(3);
  for (const label of ["Hiện ngày âm lịch Việt Nam", "Đếm ngược", "Kiểu lịch", "Hiện bản đồ nhúng hoặc hướng dẫn chỉ đường", "Hiện ảnh địa điểm"]) {
    await expect(information.getByLabel(label, { exact: true })).toHaveCount(0);
  }
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  const utilities = page.getByRole("region", { name: "Hiệu ứng và nhạc cưới" });
  await expect(utilities.getByRole("heading", { name: "Lịch & đếm ngược", exact: true })).toHaveCount(1);
  for (const label of ["Múi giờ lịch", "Ngày giờ cưới chính", "Tên sự kiện", "Ngày giờ buổi lễ", "Tên địa điểm", "Địa chỉ đầy đủ", "Liên kết Google Maps"]) {
    await expect(utilities.getByLabel(label, { exact: true })).toHaveCount(0);
  }
  await expect(utilities.locator(".module-event-editor")).toHaveCount(0);
  await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
  await expect(utilities.getByRole("button", { name: "Thêm sự kiện" })).toHaveCount(0);
  await expect(utilities.getByLabel("Ẩn thương hiệu Cardora")).toHaveCount(1);
  await expect(utilities.getByRole("checkbox", { name: "Xác nhận tham dự", exact: true })).toHaveCount(1);
  await expect(utilities.getByLabel("Hiện ngày âm lịch Việt Nam")).toHaveCount(1);
  await expect(utilities.getByRole("checkbox", { name: "Đếm ngược", exact: true })).toHaveCount(1);
  await expect(utilities.getByLabel("Kiểu lịch")).toHaveCount(1);
  const visibility = utilities.getByRole("group", { name: "Nội dung hiển thị" });
  await expect(visibility).toHaveCount(1);
  expect(await visibility.locator(".information-section-name").allTextContents()).toEqual([
    "Lời mời mở đầu", "Đếm ngược", "Hai chúng mình", "Chuyện tình yêu", "Album ảnh",
    "Lịch trình lễ cưới", "Xác nhận tham dự", "Sổ lưu bút", "Quà mừng cưới", "Lời cảm ơn",
  ]);
  await expect(visibility.locator(".entitlement-label")).toHaveCount(2);
  expect(await visibility.evaluate((element) => {
    const aside = element.closest("aside")!;
    const configurations = aside.querySelectorAll(".utilities-group, .section-layout-settings");
    return Array.from(configurations).every((other) => other === element || !!(other.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);
  await expect(utilities.getByRole("checkbox", { name: "Hiện đếm ngược", exact: true })).toHaveCount(0);
  await expect(utilities.getByRole("checkbox", { name: "Bật xác nhận tham dự (RSVP)", exact: true })).toHaveCount(0);
});

for (const width of [1440, 390]) test(`independent ceremony timezone editing and deletion persist at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.clock.setFixedTime(new Date("2028-04-20T08:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/just-married");
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  const information = page.locator(".editor-section");
  await information.getByLabel("Múi giờ lịch").selectOption("Asia/Tokyo");
  await information.getByLabel("Ngày giờ cưới chính").fill("2028-04-21T17:00");
  await information.getByRole("button", { name: "Lưu ngày cưới", exact: true }).click();
  const events = information.locator(".module-event-editor");
  const secondBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!).weddingEvents[1]);
  await events.first().getByLabel("Múi giờ buổi lễ").selectOption("America/New_York");
  await events.first().getByLabel("Ngày giờ buổi lễ").fill("2028-03-01T10:30");
  await events.first().getByLabel("Tên sự kiện").fill("Lễ riêng tại New York");
  await events.first().getByRole("button", { name: "Lưu buổi lễ" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!).weddingEvents[0])).toMatchObject({
    title: "Lễ riêng tại New York", timezone: "America/New_York", date: "2028-03-01T15:30:00.000Z",
  });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!).weddingEvents[1])).toEqual(secondBefore);
  await information.getByRole("button", { name: "Thêm sự kiện" }).click();
  await events.last().getByLabel("Tên sự kiện").fill("Lễ tại Paris");
  await events.last().getByLabel("Múi giờ buổi lễ").selectOption("Europe/Paris");
  await events.last().getByLabel("Ngày giờ buổi lễ").fill("2028-03-02T12:00");
  await events.last().getByRole("button", { name: "Lưu buổi lễ" }).click();
  await events.last().getByRole("button", { name: "Lên", exact: true }).click();
  await expect(events.nth(2).getByLabel("Tên sự kiện")).toHaveValue("Lễ tại Paris");
  await events.last().getByRole("button", { name: "Xóa sự kiện" }).click();
  await expect(events).toHaveCount(3);
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByLabel("Hiện ngày âm lịch Việt Nam").check();
  await page.getByRole("checkbox", { name: "Đếm ngược", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "Đếm ngược", exact: true }).check();
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(preview.locator(".wedding-countdown")).toHaveCount(1);
  for (const [unit, value] of [["days", "01"], ["hours", "00"], ["minutes", "00"], ["seconds", "00"]]) {
    await expect(preview.locator(`[data-text-id="countdown:${unit}:value"]`)).toHaveText(value);
  }
  await expect(preview.locator(".hero-lunar-date")).toHaveCount(1);
  await expect(preview.locator(".venue-event").first()).toContainText("Lễ riêng tại New York");
  await expect(preview.locator(".venue-event").nth(2)).toContainText("Lễ tại Paris");
  await page.reload();
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await expect(information.getByLabel("Múi giờ lịch")).toHaveValue("Asia/Tokyo");
  await expect(information.getByLabel("Ngày giờ cưới chính")).toHaveValue("2028-04-21T17:00");
  await expect(events.first().getByLabel("Múi giờ buổi lễ")).toHaveValue("America/New_York");
  await expect(events.first().getByLabel("Ngày giờ buổi lễ")).toHaveValue("2028-03-01T10:30");
  await expect(events.nth(2).getByLabel("Múi giờ buổi lễ")).toHaveValue("Europe/Paris");
  expect(await information.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test("map resolution saves the selected event and ignores stale responses", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("https://maps.google.com/maps?**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Bản đồ</title>" }));
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  const events = app.locator(".module-event-editor");
  const first = events.first();
  await expect(first.getByText("Cài đặt nâng cao")).toHaveCount(0);
  await first.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/Flower+Garden");
  await first.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(first.getByRole("status")).toContainText("Đã cập nhật bản đồ");
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(preview.locator(".venue-event").first()).toHaveAttribute("data-editor-section-highlight", "true");
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Flower+Garden&output=embed");
  await expect(preview.locator(".venue-event").nth(1).locator(".venue-map")).toHaveCount(0);
  await page.reload();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  await preview.locator(".venue-event").first().scrollIntoViewIfNeeded();
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Flower+Garden&output=embed");
  await first.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/Rose+Garden");
  await first.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(first.getByRole("status")).toContainText("Đã cập nhật bản đồ");
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Rose+Garden&output=embed");
  await first.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/New");
  await first.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(first.getByRole("status")).toContainText("Đã cập nhật bản đồ");
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=New&output=embed");
  await page.route("**/api/maps/resolve", (route) => route.fulfill({ status: 400, json: { error: "Không tìm thấy địa điểm." } }));
  await first.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/Invalid");
  await first.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(first.getByRole("alert")).toContainText("chưa được áp dụng");
  await expect(preview.locator(".venue-event").first().getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", "https://www.google.com/maps/place/New");
  await first.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await expect(first.getByRole("alert")).toContainText("chưa được áp dụng");
  const expectedError = errors.get(page)!.indexOf("Failed to load resource: the server responded with a status of 400 (Bad Request)");
  expect(expectedError).toBeGreaterThanOrEqual(0);
  errors.get(page)!.splice(expectedError, 1);
  await page.unroute("**/api/maps/resolve");
  let release!: () => void;
  let finish!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  const completed = new Promise<void>((resolve) => { finish = resolve; });
  await page.route("**/api/maps/resolve", async (route) => { await delayed; await route.fulfill({ json: { embedUrl: "https://maps.google.com/maps?q=Old&output=embed" } }).catch(() => {}); finish(); });
  await first.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(first.getByRole("button", { name: "Đang cập nhật bản đồ…" })).toBeDisabled();
  await first.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/New");
  release();
  await completed;
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=New&output=embed");
  await page.unroute("**/api/maps/resolve");
  const second = events.nth(1);
  await second.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/Second");
  await second.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(second.getByRole("status")).toContainText("Đã cập nhật bản đồ");
  await expect(preview.locator(".venue-event").nth(1).locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Second&output=embed");
  await expect(preview.locator(".venue-event").first().locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=New&output=embed");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích" }).click();
  const globalMaps = app.getByRole("checkbox", { name: "Hiện bản đồ nhúng hoặc hướng dẫn chỉ đường" });
  await globalMaps.uncheck();
  await expect(preview.locator(".venue-event .venue-map")).toHaveCount(0);
  await globalMaps.check();
  await expect(preview.locator(".venue-event .venue-map")).toHaveCount(2);
});

test("legacy embeds require confirmation before replacement", async ({ page }) => {
  const document = { ...defaultPresentation("just-married"), weddingEvents: mockWedding.events.map((event, index) => index === 0 ? { ...event, embedUrl: "https://www.google.com/maps/embed?pb=legacy", description: "Thông tin đã lưu", image: "/images/couple.jpg", latitude: 10, longitude: 106, mapVisible: false } : index === 1 ? { ...event, visible: false } : event) };
  await page.addInitScript((value) => localStorage.setItem("hy:presentation:just-married:v1", JSON.stringify(value)), document);
  await page.route("https://maps.google.com/maps?**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Bản đồ</title>" }));
  await page.route("https://www.google.com/maps/embed?**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Bản đồ</title>" }));
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  const event = app.locator(".module-event-editor").first();
  await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/New");
  let confirmed = false;
  page.once("dialog", async (dialog) => { confirmed = true; await dialog.dismiss(); });
  await event.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(event.getByRole("alert")).toContainText("chưa được áp dụng");
  expect(confirmed).toBe(true);
  await event.getByLabel("Liên kết Google Maps").fill("");
  await event.getByLabel("Tên địa điểm").fill("Địa điểm đã sửa");
  await event.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!));
  expect(saved.weddingEvents[0]).toMatchObject({ embedUrl: "https://www.google.com/maps/embed?pb=legacy", description: "Thông tin đã lưu", image: "/images/couple.jpg", latitude: 10, longitude: 106, mapVisible: false });
  expect(saved.weddingEvents[1].visible).toBe(false);
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  await event.getByLabel("Liên kết Google Maps").fill("https://www.google.com/maps/place/New");
  page.once("dialog", (dialog) => dialog.accept());
  await event.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(event.getByRole("status")).toContainText("Đã cập nhật bản đồ");
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(preview.locator(".venue-event").first().locator(".venue-map")).toHaveCount(0);
});

test("failed resolution retains directions for an event without a map", async ({ page }) => {
  await page.route("**/api/maps/resolve", (route) => route.fulfill({ json: { error: "Không tìm thấy địa điểm." } }));
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  const event = app.locator(".module-event-editor").first();
  await event.getByLabel("Liên kết Google Maps").fill("https://maps.app.goo.gl/example");
  await event.getByRole("button", { name: "Cập nhật bản đồ" }).click();
  await expect(event.getByRole("alert")).toContainText("Chỉ đường vẫn khả dụng");
  await event.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!));
  expect(saved.weddingEvents[0]).toMatchObject({ mapsUrl: "https://maps.app.goo.gl/example", embedUrl: "" });
});

for (const width of [1440, 390]) test(`event defaults and saved time settings survive editing at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const document = { ...defaultPresentation("just-married"),
    calendarSettings: { ...defaultPresentation("just-married").calendarSettings, timezone: "Asia/Tokyo" },
    weddingEvents: mockWedding.events.map((event, index) => index === 0
      ? { ...event, timezone: "America/New_York", durationMinutes: 90, date: "2027-12-18T15:00:00.000Z" } : event) };
  await page.addInitScript((value) => {
    if (!localStorage.getItem("hy:presentation:just-married:v1")) {
      localStorage.setItem("hy:presentation:just-married:v1", JSON.stringify(value));
    }
  }, document);
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  const events = app.locator(".module-event-editor");
  const existing = events.first();
  await expect(existing.getByLabel("Múi giờ IANA")).toHaveCount(0);
  await expect(existing.getByLabel("Thời lượng (phút)")).toHaveCount(0);
  await expect(existing.getByText("Đổi múi giờ sẽ giữ giờ địa phương", { exact: false })).toHaveCount(0);
  expect(await existing.getByLabel("Ngày giờ buổi lễ").evaluate((input) =>
    input.closest("label")?.nextElementSibling?.textContent?.startsWith("Múi giờ buổi lễ"))).toBe(true);
  await expect(existing.getByLabel("Ngày giờ buổi lễ")).toHaveValue("2027-12-18T10:00");
  await existing.getByLabel("Ngày giờ buổi lễ").fill("2027-12-18T11:00");
  await existing.getByLabel("Tên địa điểm").fill("Địa điểm đã sửa");
  await existing.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await app.getByRole("button", { name: "Thêm sự kiện" }).click();
  const added = events.last();
  await added.getByLabel("Tên sự kiện").fill("Buổi lễ kiểm tra");
  await added.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!).weddingEvents.at(-1).title)).toBe("Buổi lễ kiểm tra");
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!));
  expect(saved.weddingEvents[0]).toMatchObject({ timezone: "America/New_York", durationMinutes: 90, date: "2027-12-18T16:00:00.000Z", venue: "Địa điểm đã sửa" });
  expect(saved.weddingEvents.at(-1)).toMatchObject({ timezone: "Asia/Ho_Chi_Minh", durationMinutes: 120, title: "Buổi lễ kiểm tra" });
});

for (const width of [1440, 390]) test(`utilities controls remain aligned and usable at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích" }).click();
  const panel = app.locator(".wedding-document-editor .utilities-settings");
  for (const title of ["Thương hiệu", "Nội dung hiển thị", "Lịch & đếm ngược", "Bản đồ & địa điểm"]) {
    await expect(app.locator(".wedding-document-editor legend, .wedding-document-editor h3").filter({ hasText: title })).toHaveCount(1);
  }
  const checkboxes = panel.locator('label:has(> input[type="checkbox"])');
  for (const label of await checkboxes.all()) {
    const layout = await label.evaluate((element) => {
      const input = element.querySelector("input")!;
      const text = element.querySelector("span")!;
      const box = input.getBoundingClientRect();
      const textBox = text.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { display: style.display, direction: style.flexDirection, align: style.alignItems, width: box.width, height: box.height, beside: textBox.left >= box.right, contained: textBox.right <= element.getBoundingClientRect().right + 1 };
    });
    expect(layout).toMatchObject({ display: "flex", direction: "row", align: "center", width: 16, height: 16, beside: true, contained: true });
  }
  const cards = panel.locator(".module-event-editor");
  await expect(cards).toHaveCount(0);
  for (const label of ["Múi giờ lịch", "Ngày giờ cưới chính", "Tên sự kiện", "Tên địa điểm"]) await expect(panel.getByLabel(label, { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Lưu ngày cưới" })).toHaveCount(0);
  expect(await panel.first().evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  const informationCards = app.locator(".editor-section .module-event-editor");
  await expect(informationCards.first().getByRole("button", { name: "Lên" })).toBeDisabled();
  await expect(informationCards.last().getByRole("button", { name: "Xuống" })).toBeDisabled();
  await expect(informationCards.first().getByRole("button", { name: "Xóa sự kiện" })).toHaveAttribute("title", "Xóa sự kiện");
  for (const label of ["Cài đặt nâng cao", "URL nhúng Google Maps", "Vĩ độ", "Kinh độ", "Mô tả", "Ảnh địa điểm", "Bỏ ảnh địa điểm", "Hiện sự kiện", "Hiện bản đồ sự kiện"]) {
    await expect(informationCards.first().getByText(label, { exact: true })).toHaveCount(0);
  }
});

for (const template of templates) test(`${template.slug}: calendar, independent venues and accessible lightbox work on mobile`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/demo/${template.slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(page.getByRole("region", { name: "Lịch ngày cưới" })).toContainText("Tháng 12");
  await expect(page.getByRole("cell", { name: "18/12/2027, ngày cưới", exact: true })).toBeVisible();
  await expect(page.locator(".venue-event")).toHaveCount(3);
  const destinations = await page.getByRole("link", { name: "Chỉ đường Google Maps" }).evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("destination")));
  expect(new Set(destinations).size).toBe(3);
  await expect(page.locator(".wedding-music-toggle")).toBeVisible();
  const calendar = page.getByRole("region", { name: "Lịch ngày cưới" });
  await expect(calendar.locator(".calendar-event-timeline > li")).toHaveCount(3);
  await expect(calendar).not.toContainText("Asia/Ho_Chi_Minh");
  await expect(calendar.getByText("Lịch hiển thị theo múi giờ")).toHaveCount(0);
  await expect(calendar.getByRole("link", { name: "Thêm Google Calendar" })).toHaveCount(0);
  await expect(calendar.getByRole("button", { name: "Tải lịch Apple / Outlook" })).toHaveCount(0);
  await expect(page.locator(".wedding-venues")).not.toContainText("Asia/Ho_Chi_Minh");
  await page.locator(".module-gallery-open").first().click();
  const dialog = page.getByRole("dialog", { name: "Album ảnh cưới", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".gallery-dialog-toolbar")).toContainText("1 / 6");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.locator(".gallery-dialog-toolbar")).toContainText("2 / 6");
  await dialog.getByRole("button", { name: "Phóng to ảnh" }).click();
  await expect(dialog.locator(".gallery-touch-frame")).toHaveAttribute("data-view-zoom", "1.5");
  await dialog.getByRole("button", { name: "Thu nhỏ ảnh" }).click();
  await dialog.locator(".gallery-touch-frame").evaluate((element) => {
    element.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true }), { touches: [{ identifier: 1, clientX: 260, clientY: 200 }] }));
    element.dispatchEvent(Object.assign(new Event("touchend", { bubbles: true }), { touches: [], changedTouches: [{ identifier: 1, clientX: 100, clientY: 205 }] }));
  });
  await expect(dialog.locator(".gallery-dialog-toolbar")).toContainText("3 / 6");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".module-gallery-open").first()).toBeFocused();
  expect(await page.evaluate(() => window.document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("event CRUD, timezone, map resolution and calendar settings persist into the actual editor iframe", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("https://maps.google.com/maps?**", (route) => route.fulfill({ contentType: "text/html", body: "<html lang='vi'><title>Bản đồ thử nghiệm</title><body>Địa điểm thử nghiệm</body></html>" }));
  await page.route("**/api/maps/resolve", (route) => route.fulfill({ json: { embedUrl: "https://maps.google.com/maps?q=Spring+Garden&output=embed" } }));
  await page.goto("/editor/just-married");
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: "Hiện ngày âm lịch Việt Nam" }).uncheck();
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  const settings = page.locator(".editor-section");
  await settings.getByLabel("Ngày giờ cưới chính").fill("2028-02-29T17:00");
  await settings.getByRole("button", { name: "Lưu ngày cưới", exact: true }).click();
  await settings.getByRole("button", { name: "Thêm sự kiện", exact: true }).click();
  let event = settings.locator(".module-event-editor").last();
  await event.getByLabel("Tên sự kiện", { exact: true }).fill("Lễ đính hôn riêng");
  await event.getByRole("combobox", { name: "Loại sự kiện", exact: true }).selectOption("engagement");
  await event.getByLabel("Ngày giờ buổi lễ", { exact: true }).fill("2028-03-01T10:30");
  await event.getByLabel("Tên địa điểm", { exact: true }).fill("Vườn Mùa Xuân");
  await event.getByRole("textbox", { name: "Địa chỉ đầy đủ", exact: true }).fill("10 Phố Hoa, Hà Nội");
  await event.getByLabel("Liên kết Google Maps").fill("https://maps.app.goo.gl/example");
  await event.getByRole("button", { name: "Cập nhật bản đồ", exact: true }).click();
  await expect(event.getByRole("status")).toContainText("Đã cập nhật bản đồ");
  await event.getByRole("button", { name: "Xem trước bản đồ", exact: true }).click();
  await expect(event.locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Spring+Garden&output=embed");
  await event.getByRole("button", { name: "Lưu buổi lễ", exact: true }).click();
  await expect(settings.locator(".module-event-editor")).toHaveCount(4);
  await page.reload();
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await expect(settings.getByLabel("Ngày giờ cưới chính")).toHaveValue("2028-02-29T17:00");
  event = settings.locator(".module-event-editor").last();
  await expect(event.getByLabel("Ngày giờ buổi lễ", { exact: true })).toHaveValue("2028-03-01T10:30");
  const savedEvent = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!).weddingEvents.at(-1));
  expect(savedEvent).toMatchObject({ timezone: "Asia/Ho_Chi_Minh", durationMinutes: 120, date: "2028-03-01T03:30:00.000Z" });
  await expect(event.getByRole("link", { name: "Thử chỉ đường" })).toHaveAttribute("href", "https://maps.app.goo.gl/example");
  await event.getByRole("button", { name: "Lên", exact: true }).click();
  await expect(settings.locator(".module-event-editor").nth(2)).toContainText("Lễ đính hôn riêng");
  const iframe = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await iframe.scrollIntoViewIfNeeded();
  const frame = iframe.contentFrame();
  await expect(frame.locator("#wedding-calendar")).toContainText("Tháng 2");
  await expect(frame.locator("#events")).toContainText("Vườn Mùa Xuân");
  await frame.locator(".venue-event").filter({ hasText: "Vườn Mùa Xuân" }).scrollIntoViewIfNeeded();
  await expect(frame.locator("#events iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Spring+Garden&output=embed");
  await expect(frame.locator("#events iframe")).not.toHaveAttribute("srcdoc");
  await expect(frame.locator(".venue-event").first().locator(".venue-map")).toHaveCount(0);
  await expect(frame.locator("#events")).not.toContainText("Bản đồ nhúng chưa được thiết lập");
  const mapButton = frame.getByRole("button", { name: "Bật tương tác bản đồ", exact: true });
  await mapButton.scrollIntoViewIfNeeded();
  const mapPoint = await mapButton.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const iframe = window.frameElement as HTMLIFrameElement;
    const iframeRect = iframe.getBoundingClientRect();
    const scale = iframeRect.width / iframe.offsetWidth;
    return { x: iframeRect.left + (rect.left + rect.width / 2) * scale, y: iframeRect.top + (rect.top + rect.height / 2) * scale };
  });
  await page.mouse.click(mapPoint.x, mapPoint.y);
  await expect(frame.locator("#events iframe")).toHaveCSS("pointer-events", "auto");
  const demo = await page.context().newPage();
  await demo.goto("/demo/just-married");
  await demo.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const venue = demo.locator(".venue-event").filter({ hasText: "Vườn Mùa Xuân" });
  await venue.scrollIntoViewIfNeeded();
  await expect(venue.locator("iframe")).toHaveAttribute("src", "https://maps.google.com/maps?q=Spring+Garden&output=embed");
  await expect(venue.getByRole("link", { name: "Chỉ đường Google Maps" })).toHaveAttribute("href", "https://maps.app.goo.gl/example");
  await expect(demo.locator(".venue-event").first().locator(".venue-map")).toHaveCount(0);
  await demo.close();
  await settings.locator(".module-event-editor").nth(2).getByRole("button", { name: "Xóa sự kiện", exact: true }).click();
  await expect(settings.locator(".module-event-editor")).toHaveCount(3);
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Hiện ngày âm lịch Việt Nam" })).not.toBeChecked();
});

test("every template's hero honors the document timezone across midnight", async ({ page }) => {
  const documents = templates.map((template) => ({
    key: `hy:presentation:${template.slug}:v1`,
    document: { ...defaultPresentation(template.slug), weddingDate: "2028-01-01T04:00:00Z", calendarSettings: { ...defaultPresentation(template.slug).calendarSettings, timezone: "America/New_York" } },
  }));
  await page.addInitScript((documents) => { for (const { key, document } of documents) localStorage.setItem(key, JSON.stringify(document)); }, documents);
  for (const template of templates) {
    await page.goto(`/demo/${template.slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    await expect(page.locator(".wedding-hero")).toContainText(template.slug === "the-eternity" ? "31 tháng 12, 2027" : "31/12/2027");
    await expect(page.getByRole("cell", { name: "31/12/2027, ngày cưới", exact: true })).toHaveCount(1);
  }
});

test("legacy dates outside the supported calendar range keep the invitation usable", async ({ page }) => {
  const document = { ...defaultPresentation("dear-love"), weddingDate: "2200-01-01T04:00:00Z" };
  await page.addInitScript((document) => localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(document)), document);
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(page.getByRole("region", { name: "Lịch ngày cưới" }).getByRole("status")).toContainText("Ngày đã lưu vẫn được giữ");
  await expect(page.locator(".venue-event")).toHaveCount(3);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).weddingDate)).toBe("2200-01-01T04:00:00Z");
});

test("lunar dates update for the wedding and separate event timezones and survive reload", async ({ page }) => {
  const document = { ...defaultPresentation("just-married"), weddingDate: "2024-02-09T17:30:00Z", calendarSettings: { ...defaultPresentation("just-married").calendarSettings, timezone: "Asia/Ho_Chi_Minh", lunar: false }, weddingEvents: mockWedding.events.map((event, index) => ({ ...event, date: index === 0 ? "2023-03-22T05:00:00Z" : "2024-02-09T17:30:00Z", timezone: index === 1 ? "America/New_York" : "Asia/Ho_Chi_Minh" })) };
  await page.addInitScript((value) => { if (!localStorage.getItem("hy:presentation:just-married:v1")) localStorage.setItem("hy:presentation:just-married:v1", JSON.stringify(value)); }, document);
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích" }).click();
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(preview.locator(".hero-lunar-date")).toHaveCount(0);
  await app.getByLabel("Hiện ngày âm lịch Việt Nam").check();
  await expect(preview.locator(".hero-lunar-date")).toHaveText("Ngày 1 tháng 1 năm Giáp Thìn (Âm lịch)");
  await expect(preview.locator(".venue-event").nth(0).locator(".event-lunar-date")).toHaveText("Ngày 1 tháng 2 nhuận năm Quý Mão (Âm lịch)");
  await expect(preview.locator(".venue-event").nth(1).locator(".event-lunar-date")).toHaveText("Ngày 30 tháng 12 năm Quý Mão (Âm lịch)");
  await expect(preview.locator(".calendar-event-timeline > li").nth(0).locator(".event-lunar-date")).toHaveText("1/2 nhuận năm Quý Mão (Âm lịch)");
  await expect(preview.locator(".calendar-event-timeline > li").nth(1).locator(".event-lunar-date")).toHaveText("30/12 năm Quý Mão (Âm lịch)");
  await expect(preview.locator(".calendar-event-timeline > li").nth(1).locator("time")).toContainText("12:30");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  await app.getByLabel("Ngày giờ cưới chính").fill("2007-02-17T12:00");
  await app.getByRole("button", { name: "Lưu ngày cưới" }).click();
  await expect(preview.locator(".hero-lunar-date")).toHaveText("Ngày 1 tháng 1 năm Đinh Hợi (Âm lịch)");
  const event = app.locator(".module-event-editor").first();
  await event.getByLabel("Ngày giờ buổi lễ").fill("2024-02-10T12:00");
  await event.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await expect(preview.locator(".venue-event").first().locator(".event-lunar-date")).toHaveText("Ngày 1 tháng 1 năm Giáp Thìn (Âm lịch)");
  await page.reload();
  await expect(preview.locator(".hero-lunar-date")).toHaveText("Ngày 1 tháng 1 năm Đinh Hợi (Âm lịch)");
  await expect(preview.locator(".venue-event").first().locator(".event-lunar-date")).toHaveText("Ngày 1 tháng 1 năm Giáp Thìn (Âm lịch)");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích" }).click();
  await app.getByLabel("Hiện ngày âm lịch Việt Nam").uncheck();
  await expect(preview.locator(".hero-lunar-date, .event-lunar-date")).toHaveCount(0);
});

for (const width of [320, 375, 460]) test(`calendar timeline remains compact at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  const document = { ...defaultPresentation("just-married"), calendarSettings: { ...defaultPresentation("just-married").calendarSettings, lunar: true } };
  await page.addInitScript((value) => localStorage.setItem("hy:presentation:just-married:v1", JSON.stringify(value)), document);
  await page.goto("/demo/just-married");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const calendar = page.getByRole("region", { name: "Lịch ngày cưới" });
  await expect(calendar.getByRole("heading", { name: "Lịch trình ngày cưới" })).toHaveCount(1);
  await expect(calendar.getByText("Giờ Việt Nam", { exact: false })).toHaveCount(0);
  const rows = calendar.locator(".calendar-event-timeline > li");
  await expect(rows).toHaveCount(3);
  const layout = await rows.evaluateAll((elements) => elements.map((row) => {
    const time = row.querySelector("time")!;
    const lunar = row.querySelector(".event-lunar-date")!;
    const date = row.querySelector(".calendar-event-date")!;
    const clock = row.querySelector(".calendar-event-time")!;
    return { top: getComputedStyle(row).borderTopWidth, bottom: getComputedStyle(row).borderBottomWidth, sideBySide: lunar.getBoundingClientRect().left > time.getBoundingClientRect().right, separateLines: date.getBoundingClientRect().top >= clock.getBoundingClientRect().bottom - 1, overflow: row.scrollWidth > row.clientWidth + 1 };
  }));
  expect(layout.map((item) => item.top)).toEqual(["0px", "1px", "1px"]);
  expect(layout.every((item) => item.bottom === "0px" && item.sideBySide && item.separateLines && !item.overflow)).toBe(true);
  await expect(calendar.locator(".wedding-countdown")).toHaveCSS("border-bottom-width", "0px");
  expect(await page.evaluate(() => window.document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("all templates show lunar dates beneath the wedding and event dates", async ({ page }) => {
  const documents = templates.map((template) => ({ key: `hy:presentation:${template.slug}:v1`, document: { ...defaultPresentation(template.slug), weddingDate: "2024-02-10T05:00:00Z", calendarSettings: { ...defaultPresentation(template.slug).calendarSettings, lunar: true } } }));
  await page.addInitScript((values) => { for (const { key, document } of values) localStorage.setItem(key, JSON.stringify(document)); }, documents);
  for (const template of templates) {
    await page.goto(`/demo/${template.slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".wedding-hero .hero-lunar-date")).toHaveText("Ngày 1 tháng 1 năm Giáp Thìn (Âm lịch)");
    await expect(page.locator(".venue-event .event-lunar-date")).toHaveCount(3);
    await expect(page.locator(".wedding-hero [data-text-id='hero.date'] + .hero-lunar-date")).toHaveCount(1);
    await expect(page.locator(".venue-event time + .event-lunar-date")).toHaveCount(3);
    const sizes = await page.locator(".wedding-hero [data-text-id='hero.date']").evaluate((element) => ({ gregorian: parseFloat(getComputedStyle(element).fontSize), lunar: parseFloat(getComputedStyle(element.nextElementSibling!).fontSize) }));
    expect(sizes.lunar, template.slug).toBeLessThan(sizes.gregorian);
  }
});

test("custom artwork date layers show the lunar date without changing stored artwork", async ({ page }) => {
  const artwork = createArtwork();
  const document = { ...defaultPresentation("just-married"), useTemplateHero: false, weddingDate: "2024-02-10T05:00:00Z", calendarSettings: { ...defaultPresentation("just-married").calendarSettings, lunar: true } };
  await page.addInitScript(({ artwork, document }) => {
    localStorage.setItem("hy:artwork:just-married:v1", JSON.stringify(artwork));
    localStorage.setItem("hy:presentation:just-married:v1", JSON.stringify(document));
  }, { artwork, document });
  await page.goto("/demo/just-married");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".saved-artwork-hero [data-text-binding='date'] + .hero-lunar-date")).toHaveText("Ngày 1 tháng 1 năm Giáp Thìn (Âm lịch)");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:artwork:just-married:v1")!))).toEqual(artwork);
});

test("authorized image multi-upload, drag reorder, crop, replacement and deletion persist in IndexedDB", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh", exact: true }).click();
  const settings = page.getByRole("region", { name: "Hiệu ứng và nhạc cưới" });
  const photos = settings.locator(".module-photo-editor");
  await settings.getByLabel(/Thêm nhiều ảnh/).setInputFiles({ name: "hong.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(settings.getByRole("alert")).toContainText("Nội dung ảnh không khớp");
  await expect(photos).toHaveCount(6);
  await settings.getByLabel(/Thêm nhiều ảnh/).setInputFiles(["public/images/couple.jpg", "public/images/flowers.jpg"]);
  await expect(photos).toHaveCount(8);
  let photo = photos.nth(6);
  await photo.locator("summary").click();
  await photo.getByLabel("Chú thích", { exact: true }).fill("Kỷ niệm mới");
  await photo.getByLabel("Văn bản thay thế", { exact: true }).fill("Hai bạn dưới nắng");
  await photo.getByLabel(/Tiêu điểm ngang/).fill("25");
  await photo.getByLabel(/Tiêu điểm dọc/).fill("70");
  await photo.getByRole("button", { name: "Lên", exact: true }).click();
  photo = photos.nth(5);
  await expect(photo.locator("summary")).toContainText("Kỷ niệm mới");
  await photos.nth(6).locator("summary").click();
  const handles = settings.locator(".gallery-drag-handle");
  await handles.nth(5).focus();
  await page.keyboard.press("Space");
  await expect(handles.nth(5)).toHaveAttribute("aria-pressed", "true");
  const announcements = settings.getByRole("status");
  for (let attempt = 0; attempt < 5; attempt++) {
    if ((await announcements.allTextContents()).some((text) => text.includes("vị trí 7"))) break;
    await page.keyboard.press("ArrowDown");
  }
  const announcement = settings.getByRole("status").filter({ hasText: /^Ảnh đang ở vị trí/ });
  await expect(announcement).toHaveText("Ảnh đang ở vị trí 7 trong 8 ảnh.");
  await page.keyboard.press("Space");
  await expect(photos.nth(6).locator("summary")).toContainText("Kỷ niệm mới");
  await settings.getByRole("group", { name: "Bố cục album" }).getByRole("button", { name: "Băng chuyền" }).click();
  await page.reload();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh", exact: true }).click();
  await expect(settings.getByRole("group", { name: "Bố cục album" }).getByRole("button", { name: "Băng chuyền" })).toHaveAttribute("aria-pressed", "true");
  await expect(photos).toHaveCount(8);
  photo = photos.filter({ hasText: "Kỷ niệm mới" });
  await photo.locator("summary").click();
  await expect(photo.getByLabel(/Tiêu điểm ngang/)).toHaveValue("25");
  await photo.getByLabel("Thay ảnh", { exact: true }).setInputFiles("public/images/table.jpg");
  await expect(settings.getByRole("status").filter({ hasText: "Đang kiểm tra" })).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "Xem thử album & lightbox", exact: true })).toHaveCount(0);
  await photo.getByRole("button", { name: "Xóa ảnh", exact: true }).click();
  await expect(photos).toHaveCount(7);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!));
  expect(JSON.stringify(saved).length).toBeLessThan(15000);
  expect(saved.galleryImages.some((image: { src: string }) => image.src.startsWith("local-image:"))).toBe(true);
});

test("template switching preserves canonical wedding data and leaves other drafts isolated", async ({ page }) => {
  const records = new Map<string, string>();
  const storage = { getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, value: string) => records.set(key, value) };
  const first = createWeddingDraft(templates[0], storage);
  const other = createWeddingDraft(templates[1], storage);
  await page.addInitScript((entries) => { for (const [key, value] of entries) if (!localStorage.getItem(key)) localStorage.setItem(key, value); }, [...records]);
  await page.goto(`/editor/${first.id}`);
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  const information = page.locator(".editor-section");
  const settings = page.getByRole("region", { name: "Hiệu ứng và nhạc cưới" });
  await information.getByLabel("Ngày giờ cưới chính").fill("2029-01-20T15:00");
  await information.getByRole("button", { name: "Lưu ngày cưới", exact: true }).click();
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await settings.getByLabel("Chuyển thiết kế, giữ thông tin").selectOption("amour");
  await expect(page.getByRole("textbox", { name: "Tên thiệp", exact: true })).toHaveValue("Thiệp cưới Amour");
  await page.reload();
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await expect(information.getByLabel("Ngày giờ cưới chính")).toHaveValue("2029-01-20T15:00");
  const unchanged = await page.evaluate((id) => localStorage.getItem(`hy:wedding-draft:${id}:v1`), other.id);
  expect(JSON.parse(unchanged!)).toEqual(other);
});
