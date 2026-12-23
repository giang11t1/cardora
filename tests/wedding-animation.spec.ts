import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";

const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const found: string[] = [];
  errors.set(page, found);
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") found.push(message.text()); });
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

function originalTone() {
  const rate = 22050;
  const samples = rate * 2;
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) bytes.writeInt16LE(Math.round(Math.sin(index / rate * 2 * Math.PI * 330) * 1000), 44 + index * 2);
  return { name: "giai-dieu-tu-sang-tac.wav", mimeType: "audio/wav", buffer: bytes };
}

for (const template of templates) test(`${template.slug}: distinct real invitation fits mobile and all sections remain reachable`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`/demo/${template.slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-opening")).toHaveCount(0);
  await expect(page.locator("main")).not.toHaveAttribute("inert", "");
  await expect(page.locator("h1:visible")).toContainText(weddingForTemplate(template).couple.groom.name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const selector of ["#events", "#rsvp", "#guestbook", ".wedding-closing"]) {
    await page.locator(selector).scrollIntoViewIfNeeded();
    await expect(page.locator(selector)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("curved wedding road drives the original car with iframe-local scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/demo/just-married");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const car = page.locator('[data-testid="wedding-road"] svg > g').last();
  await page.locator('[data-testid="wedding-road"]').scrollIntoViewIfNeeded();
  const first = await car.evaluate((element) => getComputedStyle(element).offsetDistance);
  await page.evaluate(() => scrollBy({ top: 180, behavior: "instant" }));
  await expect.poll(() => car.evaluate((element) => getComputedStyle(element).offsetDistance)).not.toBe(first);
  const roadDistance = await car.evaluate((element) => {
    if (!(element instanceof SVGGraphicsElement)) throw new Error("Missing SVG car");
    const svg = element.closest("svg");
    const path = svg?.querySelector("defs > path");
    if (!(path instanceof SVGPathElement) || !svg?.getScreenCTM() || !element.getScreenCTM()) throw new Error("Missing curved SVG road");
    const progress = Number.parseFloat(getComputedStyle(element).offsetDistance) / 100;
    const point = path.getPointAtLength(path.getTotalLength() * progress);
    const expected = new DOMPoint(point.x, point.y).matrixTransform(svg.getScreenCTM()!);
    const actual = new DOMPoint(0, 0).matrixTransform(element.getScreenCTM()!);
    return Math.hypot(expected.x - actual.x, expected.y - actual.y);
  });
  expect(roadDistance).toBeLessThan(15);
  await expect(page.locator(".road-bride")).toContainText("Nhà gái");
  await expect(page.locator(".road-groom")).toContainText("Nhà trai");
});

test("wish reactions and shared guestbook submissions remain temporary", async ({ page }) => {
  await page.goto("/demo/hy-su");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.getByRole("button", { name: "Gửi trái tim demo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  const overlay = page.getByRole("complementary", { name: "Lời chúc trực tiếp", exact: true });
  await overlay.getByRole("textbox", { name: "Tên trên lời chúc" }).fill("Khách thử nghiệm");
  await overlay.getByRole("textbox", { name: "Lời chúc nổi" }).fill("Một ngày thật nhiều niềm vui.");
  await overlay.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
  await expect(page.locator(".wish-compose")).toHaveCount(0);
  await expect(page.locator(".reaction-particle")).toHaveCount(5);
  await expect(page.locator(".reaction-particle")).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator("#guestbook")).toContainText("Một ngày thật nhiều niềm vui.");
  await page.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  await overlay.getByRole("textbox", { name: "Tên trên lời chúc" }).fill("Khách thử nghiệm");
  await overlay.getByRole("textbox", { name: "Lời chúc nổi" }).fill("Thử gửi quá nhanh.");
  await overlay.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
  await expect(overlay.getByRole("alert")).toContainText("5 giây");
  await page.reload();
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator("#guestbook")).not.toContainText("Một ngày thật nhiều niềm vui.");
});

test("section and element settings persist, replay and render in the live editor iframe", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await page.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  const properties = page.locator(".atelier-properties");
  await properties.getByRole("combobox", { name: "Hiệu ứng", exact: true }).selectOption("rotate-in");
  await page.getByRole("button", { name: "Lưu trang bìa", exact: true }).click();
  const settings = page.getByRole("region", { name: "Hiệu ứng và nhạc cưới" });
  await settings.getByRole("combobox", { name: "Phần thiệp" }).selectOption("story");
  await settings.getByRole("combobox", { name: "Hiệu ứng", exact: true }).selectOption("clip-reveal");
  await settings.getByRole("combobox", { name: "Màn mở thiệp" }).selectOption("magazine-cover");
  await settings.getByRole("button", { name: "Chạy thử hiệu ứng" }).click();
  const frame = settings.frameLocator("iframe");
  await expect(frame.locator(".opening-magazine-cover")).toHaveCount(0);
  await expect(frame.locator('[data-animation="clip-reveal"] .story-section')).toHaveCount(1);
  await page.reload();
  await settings.getByRole("combobox", { name: "Phần thiệp" }).selectOption("story");
  await expect(settings.getByRole("combobox", { name: "Hiệu ứng", exact: true })).toHaveValue("clip-reveal");
  await expect(settings.getByRole("combobox", { name: "Màn mở thiệp" })).toHaveValue("magazine-cover");
  await page.getByRole("button", { name: "Mở bản đã lưu để chỉnh sửa" }).click();
  await page.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await expect(properties.getByRole("combobox", { name: "Hiệu ứng", exact: true })).toHaveValue("rotate-in");
});

test("authorized audio uploads persist in IndexedDB; manual mode and teardown work", async ({ page }) => {
  await page.addInitScript(() => {
    const instances: HTMLAudioElement[] = [];
    Object.assign(window, { weddingAudioInstances: instances });
    const Original = window.Audio;
    window.Audio = class extends Original { constructor(src?: string) { super(src); instances.push(this); } };
  });
  await page.goto("/editor/love-letter");
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  const settings = page.getByRole("region", { name: "Cài đặt nhạc nền" });
  await expect(settings).toContainText("Ngày chung đôi · Nhạc thử nghiệm");
  await settings.getByRole("checkbox", { name: /^Tôi sở hữu/ }).check();
  await settings.getByLabel("Chọn tệp nhạc có quyền sử dụng").setInputFiles(originalTone());
  await expect(settings.getByRole("status").filter({ hasText: "Đã lưu nhạc" })).toBeVisible();
  await settings.getByRole("combobox", { name: "Bắt đầu phát" }).selectOption("manual");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:love-letter:v1")!));
  expect(saved.music.trackId).toMatch(/^local:/);
  expect(saved.music.enabled).toBe(true);
  expect(JSON.stringify(saved).length).toBeLessThan(5000);
  await page.reload();
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await expect(settings.getByRole("radio").filter({ visible: true }).last()).toBeChecked();
  const frameElement = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  await frameElement.scrollIntoViewIfNeeded();
  const frame = frameElement.contentFrame();
  await expect(frame.locator(".opening-consent")).toHaveCount(0);
  await expect(frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "false");
  await frame.getByRole("button", { name: "Bật nhạc nền", exact: true }).click();
  await expect(frame.getByRole("button", { name: "Tắt nhạc nền", exact: true })).toHaveAttribute("aria-pressed", "true");
  const child = (await (await frameElement.elementHandle())!.contentFrame())!;
  await expect.poll(() => child.evaluate(() => {
    const instances = (window as typeof window & { weddingAudioInstances: HTMLAudioElement[] }).weddingAudioInstances;
    return instances.filter((audio) => !audio.paused).length;
  })).toBe(1);
  await page.getByRole("button", { name: "Mở lại thiệp từ đầu" }).click();
  expect(child.isDetached()).toBe(false);
  await expect(frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "true");
  const next = (await (await frameElement.elementHandle())!.contentFrame())!;
  expect(await next.evaluate(() => (window as typeof window & { weddingAudioInstances: HTMLAudioElement[] }).weddingAudioInstances.filter((audio) => !audio.paused).length)).toBe(1);
});

test("reduced motion opens immediately and disables ambient particles", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo/secret-garden");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-opening")).toHaveCount(0);
  await expect(page.locator(".wedding-ambient")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("hy-wish-sent")));
  await expect(page.locator(".reaction-particle")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gửi trái tim demo" })).toHaveCount(0);
  await page.locator("#events").scrollIntoViewIfNeeded();
  await expect(page.locator("#events")).toBeVisible();
});

test("click-triggered content stays readable and keyboard-replayable; global scroll toggle persists", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const settings = page.getByRole("region", { name: "Hiệu ứng và nhạc cưới" });
  await settings.getByRole("combobox", { name: "Kích hoạt" }).selectOption("on-click");
  await settings.getByRole("combobox", { name: "Màn mở thiệp" }).selectOption("none");
  await settings.getByRole("button", { name: "Chạy thử hiệu ứng" }).click();
  const frame = settings.frameLocator("iframe");
  await expect(frame.locator(".wedding-opening")).toHaveCount(0);
  const heading = frame.locator(".dear-invitation");
  await expect(heading).toHaveCSS("opacity", "1");
  await heading.focus();
  await heading.press("Enter");
  await expect(heading).toHaveCSS("opacity", "1");
  await settings.getByRole("checkbox", { name: "Chuyển động khi cuộn" }).uncheck();
  await expect(frame.locator(".story-section").locator("..")).toHaveCSS("opacity", "1");
  await page.reload();
  await expect(settings.getByRole("checkbox", { name: "Chuyển động khi cuộn" })).not.toBeChecked();
});
