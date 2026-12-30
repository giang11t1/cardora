import { expect, test, type Page } from "@playwright/test";
import { defaultReunionContent, reunionDraftKey } from "../src/lib/reunion-content";
import { defaultPresentation } from "../src/lib/wedding-document";
import { templateDefaultMusic } from "../src/config/music-library";

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

async function open(page: Page) {
  await page.addInitScript(({ key, draft }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(draft)); }, {
    key: reunionDraftKey(id),
    draft: { version: 1, id, templateSlug: "the-reunion", title: "Họp lớp 12A", content: defaultReunionContent(),
      themeVariant: "school", music: defaultPresentation("the-reunion").music },
  });
  await page.goto(`/editor/${id}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".reunion-workspace")).toBeVisible();
  await expect.poll(() => page.locator(".editor-preview-frame iframe").evaluate((frame: HTMLIFrameElement) => frame.offsetHeight)).toBeGreaterThan(1000);
}

async function choose(page: Page, name: string) {
  if (name === "Âm nhạc" && page.viewportSize()!.width < 768) {
    await page.getByRole("button", { name: "Thêm công cụ", exact: true }).click();
    await page.locator(".editor-more-tools-menu").getByRole("button", { name, exact: true }).click();
  } else await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name, exact: true }).click();
  await expect(page.locator(".editor-panel-heading h2")).toHaveText(name);
}

for (const width of [320, 390, 430, 820, 1440]) {
  test(`Reunion reuses responsive workspace and music controls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 932 });
    await open(page);
    await choose(page, "Thông tin");
    await expect(page.getByLabel("Tên lớp", { exact: true })).toHaveValue(defaultReunionContent().className);
    await expect(page.getByLabel("Tên trường", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Niên khóa", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Người tổ chức", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Tên chú rể", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Quà mừng cưới", exact: true })).toHaveCount(0);
    const panel = page.locator(".editor-panel-content");
    const canvas = page.locator(".editor-canvas-scroll");
    await canvas.evaluate((element) => { element.scrollTop = 200; });
    const scroll = await canvas.evaluate((element) => element.scrollTop);
    await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    expect(await canvas.evaluate((element) => element.scrollTop)).toBe(scroll);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const preview = (await page.locator(".editor-preview-frame").boundingBox())!;
    const stage = (await page.locator(".editor-preview-stage").boundingBox())!;
    expect(Math.abs(preview.x + preview.width / 2 - stage.x - stage.width / 2)).toBeLessThan(1);
    expect(await page.locator(".editor-preview-frame iframe").evaluate((element: HTMLIFrameElement) => element.offsetWidth)).toBe(390);
    await choose(page, "Tiện ích");
    await expect(page.getByLabel("Tên địa điểm", { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel("Tên lớp", { exact: true })).toBeHidden();
    await choose(page, "Hình ảnh");
    await expect(page.getByLabel("Ảnh bìa", { exact: true })).toBeVisible();
    await choose(page, "Âm nhạc");
    const music = page.getByRole("region", { name: "Cài đặt nhạc nền" });
    await expect(music.getByRole("radio", { name: "Bạn ơi về họp lớp", exact: true })).toBeChecked();
    await expect(music.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" })).toBeChecked();
    expect(await music.locator(".hy-music-check").first().evaluate((element) => getComputedStyle(element).flexDirection)).toBe("row");
    expect(await music.locator(".hy-music-track-choice").first().evaluate((element) => getComputedStyle(element).flexDirection)).toBe("row");
    const dimensions = await music.locator(".hy-music-current-track").evaluate((element) => {
      const row = element.getBoundingClientRect(), button = element.querySelector("button")!.getBoundingClientRect();
      return { width: button.width, height: button.height, inside: button.right <= row.right + 1 };
    });
    expect(dimensions).toEqual({ width: 32, height: 32, inside: true });
    const audition = music.locator(".hy-music-current-track button");
    await audition.click();
    await expect(audition).toHaveAttribute("aria-label", "Dừng nghe thử: Bạn ơi về họp lớp");
    await audition.click();
    await expect(audition).toHaveAttribute("aria-label", "Nghe thử: Bạn ơi về họp lớp");
    expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await music.getByRole("searchbox", { name: "Tìm bản nhạc" }).fill("Bạn ơi");
    await expect(music.getByRole("radio")).toHaveCount(1);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.locator(".publishing-plan.selected")).toContainText("Basic");
    await expect(page.locator(".publishing-plan.selected")).toContainText("129.000");
    await page.getByRole("button", { name: "Đóng", exact: true }).click();
  });
}

test("Reunion preserves fields across tabs, local save and current-draft preview", async ({ page }) => {
  await open(page);
  await choose(page, "Thông tin");
  await page.getByLabel("Tên lớp", { exact: true }).fill("12A cập nhật");
  await page.getByLabel("Thư mời").fill("Mời các bạn về trường xưa.");
  await choose(page, "Tiện ích");
  await page.getByLabel("Tên địa điểm", { exact: true }).first().fill("Sân trường");
  await choose(page, "Âm nhạc");
  await page.getByRole("checkbox", { name: "Bật nhạc nền cho thiệp" }).uncheck();
  await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).filter({ visible: true }).click();
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), reunionDraftKey(id))).toMatchObject({
    content: { className: "12A cập nhật", invitationLetter: "Mời các bạn về trường xưa.", locations: [{ name: "Sân trường" }] },
    music: { enabled: false, trackId: templateDefaultMusic["the-reunion"] }, themeVariant: "school",
  });
  await page.reload();
  await choose(page, "Thông tin");
  await expect(page.getByLabel("Tên lớp", { exact: true })).toHaveValue("12A cập nhật");
  await page.getByLabel("Tên lớp", { exact: true }).fill("12A xem trước");
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Xem trước", exact: true }).click();
  const preview = await popup;
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).content.className, reunionDraftKey(id))).toBe("12A xem trước");
  await expect(preview).toHaveURL(`/demo/the-reunion?draft=${id}`);
  await preview.close();
});

test("Reunion iPhone keyboard preserves preview and expands the shared settings sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await choose(page, "Thông tin");
  const sheet = page.locator(".editor-toolpanel");
  const frame = await page.locator(".editor-preview-frame iframe").elementHandle();
  await page.getByLabel("Tên lớp", { exact: true }).focus();
  await page.evaluate(() => {
    for (const [key, value] of Object.entries({ height: 440, offsetTop: 18, scale: 1 })) {
      Object.defineProperty(window.visualViewport!, key, { configurable: true, value });
    }
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect(page.locator(".editor-app")).toHaveAttribute("data-keyboard-open", "");
  await expect(page.locator(".editor-toolrail")).toBeHidden();
  expect(await frame!.evaluate((element) => element.isConnected && getComputedStyle(element).visibility === "visible")).toBe(true);
  await page.getByLabel("Tên lớp", { exact: true }).fill("12A iPhone");
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "height", { configurable: true, value: 844 });
    Object.defineProperty(window.visualViewport!, "offsetTop", { configurable: true, value: 0 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect(page.locator(".editor-app")).not.toHaveAttribute("data-keyboard-open");
  await expect(sheet).toHaveAttribute("data-sheet", "medium");
  await expect(page.getByLabel("Tên lớp", { exact: true })).toHaveValue("12A iPhone");
});

test("shared shell keeps wedding editor geometry and wedding fields unchanged", async ({ page }) => {
  await open(page);
  const metrics = async () => page.evaluate(() => ({
    header: document.querySelector(".editor-topbar")!.getBoundingClientRect().height,
    rail: document.querySelector(".editor-toolrail")!.getBoundingClientRect().width,
    panel: document.querySelector(".editor-toolpanel")!.getBoundingClientRect().width,
    preview: document.querySelector(".editor-preview-frame")!.getBoundingClientRect().width,
  }));
  const reunion = await metrics();
  await page.goto("/editor/dear-love", { waitUntil: "domcontentloaded" });
  await choose(page, "Thông tin");
  await expect.poll(() => metrics()).toEqual(reunion);
  await expect(page.getByLabel("Tên cô dâu", { exact: true })).toBeVisible();
});
