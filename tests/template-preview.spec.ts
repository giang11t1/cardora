import { expect, test, type Page } from "@playwright/test";
import { createInitialDraft } from "../src/lib/draft";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QRCodeSVG } from "qrcode.react";

declare global {
  interface Window { previewAudioContexts?: AudioContext[] }
}

const runtimeErrors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (test.info().title.startsWith("load failure") && message.text().includes("net::ERR_FAILED")) return;
    errors.push(message.text());
  });
});
test.afterEach(({ page }) => { expect(runtimeErrors.get(page)).toEqual([]); });

function previewButton(page: Page, name = "Dear Love") {
  return page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${name}`, exact: true }) }).getByRole("button", { name: "Xem trước", exact: true });
}

async function openPreview(page: Page, name = "Dear Love", path = "/templates") {
  await page.goto(path);
  const trigger = previewButton(page, name);
  await trigger.click();
  const modal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("button", { name: "Phát lại từ đầu" })).toBeEnabled();
  return modal;
}

test("catalogue preview buttons stay on the page; dialog traps/restores focus and locks scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const path of ["/", "/templates"]) {
    const modal = await openPreview(page, "Dear Love", path);
    await expect(page).toHaveURL(path);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 900);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
    }
    await modal.getByRole("button", { name: "Đóng bản xem trước" }).focus();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    await expect(previewButton(page)).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  }
  await page.goto("/templates");
  await page.getByRole("button", { name: "Xem trước", exact: true }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("actual registry templates render complete mobile invitations, and reopening another preview discards old frames", async ({ page }) => {
  const modal = await openPreview(page);
  const iframe = modal.locator("iframe");
  await expect(iframe).toHaveAttribute("src", /\/demo\/dear-love\?embed=true/);
  expect(await iframe.evaluate((element) => element.clientWidth)).toBeGreaterThanOrEqual(360);
  const oldFrame = page.frames().find((frame) => frame.url().includes("embed=true"))!;
  const live = modal.frameLocator("iframe");
  await expect(live.locator(".wedding-dear")).toBeVisible();
  for (const selector of [".wedding-countdown", "#events", "#rsvp", "#guestbook", ".gift-section", ".wedding-gallery", ".wedding-closing"]) {
    await expect(live.locator(selector)).toHaveCount(1);
  }
  await expect(live.locator(".demo-toolbar, .site-header, .site-footer")).toHaveCount(0);
  await expect(live.locator(".wedding-footer")).toContainText("Cardora");
  await modal.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await expect(modal).toHaveCount(0);
  expect(oldFrame.isDetached()).toBe(true);
  await previewButton(page, "Hỷ Sự").click();
  const traditionalModal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  await expect(traditionalModal.getByRole("button", { name: "Phát lại từ đầu" })).toBeEnabled();
  const traditionalFrame = page.frames().find((frame) => frame.url().includes("/demo/hy-su") && frame.url().includes("embed=true"))!;
  await expect(traditionalModal.frameLocator("iframe").locator(".wedding-traditional")).toBeVisible();
  await traditionalModal.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await expect(traditionalModal).toHaveCount(0);
  await previewButton(page, "The Eternity").click();
  const eternityModal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp" });
  await expect(eternityModal.getByRole("button", { name: "Phát lại từ đầu" })).toBeEnabled();
  const eternityFrame = page.frames().find((frame) => frame.url().includes("/demo/the-eternity") && frame.url().includes("embed=true"))!;
  await expect(eternityModal.frameLocator("iframe").locator(".wedding-eternity")).toBeVisible();
  expect(traditionalFrame.isDetached()).toBe(true);
  const eternityLive = eternityModal.frameLocator("iframe");
  await eternityLive.locator(".wedding-gallery button").first().click();
  await expect(eternityLive.getByRole("dialog", { name: "Album ảnh cưới" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(eternityLive.getByRole("dialog", { name: "Album ảnh cưới" })).toHaveCount(0);
  await expect(eternityModal).toBeVisible();
  await expect(eternityLive.getByRole("button", { name: "Gửi trái tim demo" })).toHaveCount(0);
  await eternityModal.getByRole("button", { name: "Đóng bản xem trước" }).click();
  await expect(previewButton(page, "The Eternity")).toBeFocused();
});

test("validated playback supports automatic scroll, manual pause, restart, single music icon and iframe Escape", async ({ page }) => {
  await page.addInitScript(() => {
    const instances: AudioContext[] = [];
    Object.assign(window, { previewAudioContexts: instances });
    const Original = window.AudioContext;
    window.AudioContext = class extends Original { constructor(options?: AudioContextOptions) { super(options); instances.push(this); } };
  });
  const modal = await openPreview(page);
  const frame = page.frames().find((item) => item.url().includes("embed=true"))!;
  expect(await frame.evaluate(() => window.previewAudioContexts?.length)).toBe(0);
  await expect(modal.frameLocator("iframe").locator(".wedding-music-toggle")).toBeVisible();
  await expect(modal.getByRole("button", { name: "Tạm dừng", exact: true })).toBeVisible();
  await expect.poll(() => frame.evaluate(() => window.scrollY)).toBeGreaterThan(10);
  await modal.getByRole("button", { name: "Tạm dừng", exact: true }).click();
  await expect(modal.getByRole("button", { name: "Tự cuộn", exact: true })).toHaveAttribute("aria-pressed", "false");
  const paused = await frame.evaluate(() => window.scrollY);
  await page.waitForTimeout(200);
  expect(await frame.evaluate(() => window.scrollY)).toBe(paused);
  await modal.getByRole("button", { name: "Tự cuộn", exact: true }).click();
  await modal.locator("iframe").hover();
  await page.mouse.wheel(0, 100);
  await expect(modal.getByRole("button", { name: "Tự cuộn", exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Tự cuộn", exact: true }).click();
  await expect(modal.getByRole("button", { name: "Tạm dừng", exact: true })).toBeVisible();
  await modal.frameLocator("iframe").locator("main").dispatchEvent("touchstart");
  await expect(modal.getByRole("button", { name: "Tự cuộn", exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Tự cuộn", exact: true }).click();
  await expect(modal.getByRole("button", { name: "Tạm dừng", exact: true })).toBeVisible();
  await frame.evaluate(() => window.scrollBy({ top: 300, behavior: "instant" }));
  await expect(modal.getByRole("button", { name: "Tự cuộn", exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Phát lại từ đầu" }).click();
  await expect(modal.frameLocator("iframe").locator(".wedding-opening")).toHaveCount(0);
  expect(await frame.evaluate(() => window.previewAudioContexts?.map((context) => context.state))).toEqual([]);
  await expect.poll(() => frame.evaluate(() => window.scrollY)).toBeLessThan(30);
  await modal.frameLocator("iframe").locator("main").click({ position: { x: 10, y: 10 } });
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  expect(frame.isDetached()).toBe(true);
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("forged origin, source, type and session messages cannot control either side", async ({ page }) => {
  const modal = await openPreview(page);
  const frame = page.frames().find((item) => item.url().includes("embed=true"))!;
  await modal.getByRole("button", { name: "Tạm dừng", exact: true }).click();
  const session = new URL(frame.url()).searchParams.get("previewSession")!;
  await page.evaluate((session) => {
    const data = { channel: "hy-preview/v1", type: "state", session, slug: "dear-love", playing: true, music: true, opened: true, reducedMotion: false };
    const source = document.querySelector<HTMLIFrameElement>("dialog iframe")!.contentWindow;
    window.dispatchEvent(new MessageEvent("message", { data, source, origin: "https://wrong.example" }));
    window.dispatchEvent(new MessageEvent("message", { data, source: window, origin: location.origin }));
    window.dispatchEvent(new MessageEvent("message", { data: { ...data, session: crypto.randomUUID() }, source, origin: location.origin }));
    window.dispatchEvent(new MessageEvent("message", { data: { ...data, type: "unexpected" }, source, origin: location.origin }));
  }, session);
  await expect(modal.getByRole("button", { name: "Tự cuộn", exact: true })).toHaveAttribute("aria-pressed", "false");
  await frame.evaluate((session) => {
    const data = { channel: "hy-preview/v1", type: "command", session, slug: "dear-love", command: "play" };
    window.dispatchEvent(new MessageEvent("message", { data, source: parent, origin: "https://wrong.example" }));
    window.dispatchEvent(new MessageEvent("message", { data, source: window, origin: location.origin }));
    window.dispatchEvent(new MessageEvent("message", { data: { ...data, session: crypto.randomUUID() }, source: parent, origin: location.origin }));
    window.dispatchEvent(new MessageEvent("message", { data: { ...data, command: "publish" }, source: parent, origin: location.origin }));
  }, session);
  await expect(modal.frameLocator("iframe").locator(".wedding-opening")).toHaveCount(0);
});

test("favorites survive refresh and QR/copy actions link to the standalone demo", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const modal = await openPreview(page);
  await modal.getByRole("button", { name: "Lưu mẫu", exact: true }).click();
  await expect(modal.getByRole("button", { name: "Đã lưu mẫu", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(modal.locator(".live-preview-qr > svg")).toHaveCount(1);
  const expectedQr = renderToStaticMarkup(createElement(QRCodeSVG, { value: "http://127.0.0.1:3100/demo/dear-love", size: 112, marginSize: 3 }));
  expect(await modal.locator(".live-preview-qr > svg path").evaluateAll((paths) => paths.map((path) => path.getAttribute("d")))).toEqual(Array.from(expectedQr.matchAll(/\sd="([^"]*)"/g), (match) => match[1]));
  await expect(modal.locator(".live-demo-address")).toHaveAttribute("href", "http://127.0.0.1:3100/demo/dear-love");
  await expect(modal.getByText(/Bạn đang dùng localhost/)).toBeVisible();
  await modal.getByRole("button", { name: "Sao chép link demo" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("http://127.0.0.1:3100/demo/dear-love");
  await page.reload();
  await page.getByRole("button", { name: "Đã lưu", exact: true }).click();
  await expect(page.locator(".template-card:visible")).toHaveCount(1);
  await previewButton(page).click();
  await expect(modal.getByRole("button", { name: "Đã lưu mẫu", exact: true })).toHaveAttribute("aria-pressed", "true");
  await modal.getByRole("button", { name: "Đã lưu mẫu", exact: true }).click();
  await expect(modal.getByRole("button", { name: "Lưu mẫu", exact: true })).toHaveAttribute("aria-pressed", "false");
  await modal.getByRole("link", { name: "Xem chi tiết", exact: true }).click();
  await expect(page).toHaveURL("/templates/dear-love");
});

test("use template creates exactly one unique valid draft, opens the editor and preserves previous customer data", async ({ page }) => {
  const modal = await openPreview(page);
  await page.evaluate(() => localStorage.setItem("hy:draft:dear-love", "previous-customer-draft"));
  await modal.getByRole("button", { name: "Dùng mẫu này", exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}$/);
  await expect(page.locator(".editor-app:visible")).toBeVisible();
  const firstUrl = page.url();
  const id = firstUrl.split("/").pop()!;
  const record = await page.evaluate((id) => JSON.parse(localStorage.getItem(`hy:wedding-draft:${id}:v1`)! ), id);
  expect(record.id).toBe(id);
  expect(record.wedding.id).toBe(id);
  expect(record.templateSlug).toBe("dear-love");
  expect(record.wedding.events).toHaveLength(3);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("hy:wedding-draft:")).length)).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("hy:draft:dear-love"))).toBe("previous-customer-draft");
  await page.reload();
  await expect(page.locator(".editor-app:visible")).toBeVisible();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin" }).click();
  await page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" }).click();
  await page.getByRole("textbox", { name: "Tên cô dâu", exact: true }).fill("Bản nháp riêng");
  await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await page.getByRole("link", { name: "Xem thiệp của bạn", exact: true }).click();
  await expect(page.locator("h1:visible")).toContainText("Bản nháp riêng");
  await openPreview(page);
  await modal.getByRole("button", { name: "Dùng mẫu này", exact: true }).click();
  await expect(page).not.toHaveURL(firstUrl);
  await expect(page.locator(".editor-app:visible")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("hy:wedding-draft:")).length)).toBe(2);
  expect(await page.evaluate((id) => JSON.parse(localStorage.getItem(`hy:draft:${id}`)!).brideName, id)).toBe("Bản nháp riêng");
});

test("embed ignores customer drafts and stores RSVP, guestbook and reactions only in demo scope", async ({ page }) => {
  const seed = createInitialDraft(weddingForTemplate(templates[2]));
  seed.brideName = "Tên khách hàng riêng tư";
  await page.goto("/templates");
  await page.evaluate((seed) => {
    localStorage.setItem("hy:draft:dear-love", JSON.stringify(seed));
    localStorage.setItem("customer:wedding:rsvp", "private response");
  }, seed);
  const posts: string[] = [];
  page.on("request", (request) => { if (request.method() === "POST") posts.push(request.url()); });
  const modal = await openPreview(page);
  const live = modal.frameLocator("iframe");
  await expect(live.locator("h1")).toContainText("Thanh Hà");
  await expect(live.locator("h1")).not.toContainText(seed.brideName);
  const rsvp = live.locator("#rsvp");
  await rsvp.getByRole("textbox", { name: "Họ và tên", exact: true }).fill("Khách xem thử");
  await rsvp.getByLabel("Số người tham dự (bao gồm bạn)").fill("2");
  await rsvp.getByLabel("Khách mời của").selectOption("bride");
  await rsvp.getByRole("button", { name: "Gửi lời hồi đáp", exact: true }).click();
  await expect(rsvp.getByRole("status")).toContainText("Đã lưu phản hồi thử nghiệm");
  const book = live.locator("#guestbook");
  await book.getByRole("textbox", { name: "Tên của bạn", exact: true }).fill("Khách xem thử");
  await book.getByRole("textbox", { name: "Lời chúc của bạn", exact: true }).fill("Một lời chúc trong bản xem trước.");
  await book.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
  await expect(book.getByRole("status")).toContainText("Đã gửi lời chúc demo");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:preview:dear-love:v1:rsvp:v2")!).length)).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("hy:preview:dear-love:v1:guestbook"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("hy:dear-love:minh-an-thanh-ha:rsvp"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("customer:wedding:rsvp"))).toBe("private response");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:draft:dear-love")!).brideName)).toBe(seed.brideName);
  expect(posts).toEqual([]);
});

test("load failure has retry and standalone recovery without stale content", async ({ page }) => {
  await page.route("**/demo/*?embed=true*", (route) => route.abort());
  await page.goto("/templates");
  await previewButton(page).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: "Chưa mở được lời mời." })).toBeVisible({ timeout: 20000 });
  await expect(modal.getByRole("link", { name: "Mở demo trực tiếp", exact: true })).toHaveAttribute("href", "/demo/dear-love");
  await page.unroute("**/demo/*?embed=true*");
  await modal.getByRole("button", { name: "Thử lại", exact: true }).click();
  await expect(modal.getByRole("button", { name: "Phát lại từ đầu" })).toBeEnabled();
  await expect(modal.frameLocator("iframe").locator(".wedding-opening")).toHaveCount(0);
});

test("reduced motion, mobile/tablet layout and independent scroll avoid overflow", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [320, 375, 768, 1024]) {
    await page.setViewportSize({ width, height: 812 });
    const modal = await openPreview(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await modal.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(modal.getByRole("button", { name: "Tự cuộn", exact: true })).toBeDisabled();
    if (width < 700) expect(await modal.locator("details").getAttribute("open")).toBeNull();
    const frame = page.frames().find((item) => item.url().includes("embed=true"))!;
    expect(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await frame.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(modal.frameLocator("iframe").locator(".wedding-closing")).toBeInViewport();
    await expect(modal.getByRole("button", { name: "Dùng mẫu này", exact: true })).toBeInViewport();
    await modal.getByRole("button", { name: "Đóng bản xem trước" }).click();
  }
});

test("storage failures are visible and never navigate to a nonexistent draft", async ({ page }) => {
  const modal = await openPreview(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Blocked", "QuotaExceededError"); }; });
  await modal.getByRole("button", { name: "Lưu mẫu", exact: true }).click();
  await expect(modal.getByText(/Không lưu được bản demo/).first()).toBeVisible();
  await modal.getByRole("button", { name: "Dùng mẫu này", exact: true }).click();
  await expect(modal.locator(".live-preview-feedback")).toContainText("Không tạo được bản nháp");
  await expect(page).toHaveURL("/templates");
});
