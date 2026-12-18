import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { observeAudio } from "./wedding-music-fixture";

const iframe = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]';
const preview = (page: Page) => page.frameLocator(iframe);

async function openInformation(page: Page) {
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await expect(page.getByLabel("Tên cô dâu", { exact: true })).toBeVisible();
  await expect(page.locator(".editor-start")).toHaveCount(0);
}

async function saveDraft(page: Page) {
  if (page.viewportSize()!.width < 768) await page.getByLabel("Thao tác khác", { exact: true }).click();
  await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
}

for (const width of [1440, 390, 320]) {
  test(`information form edits wedding details directly at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/editor/dear-love");
    await openInformation(page);
    const panel = page.locator(".editor-panel-content");
    await expect(page.getByRole("button", { name: "Chọn mẫu & cá nhân hóa" })).toHaveCount(0);
    await expect(page.getByText("Thêm tên hai bạn, ngày cưới và thông tin buổi lễ. Các mẫu đều dùng chung dữ liệu, không cần viết mã.")).toHaveCount(0);
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Anh");
    await page.getByLabel("Ngày giờ cưới chính").fill("2028-04-21T17:00");
    await page.getByRole("button", { name: "Lưu ngày cưới", exact: true }).click();
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
    await page.getByLabel("Hiện ngày âm lịch Việt Nam").check();
    await expect(preview(page).locator(".hero-lunar-date")).toHaveCount(1);
    await expect(preview(page).locator('[data-text-id="hero.date"]')).toContainText("2028");
    await openInformation(page);
    const ceremony = page.locator(".editor-section .module-event-editor").first();
    await ceremony.getByLabel("Tên địa điểm").fill("Nhà hàng Hoa");
    await ceremony.getByLabel("Địa chỉ đầy đủ").fill("12 Đường Hoa, Hà Nội");
    await ceremony.getByRole("button", { name: "Lưu buổi lễ", exact: true }).click();
    await expect(preview(page).locator('[data-text-binding$=":venue"]').first()).toHaveText("Nhà hàng Hoa");
    await expect(page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    const header = page.locator(".editor-panel-heading");
    const before = await header.boundingBox();
    await panel.evaluate((node) => node.scrollTo({ top: node.scrollHeight, behavior: "instant" }));
    expect(await header.boundingBox()).toEqual(before);
    await saveDraft(page);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:draft:dear-love")!).brideName)).toBe("Ngọc Anh");
    await page.reload();
    await openInformation(page);
    await expect(page.getByLabel("Ngày giờ cưới chính")).toHaveValue("2028-04-21T17:00");
    await expect(ceremony.getByLabel("Tên địa điểm")).toHaveValue("Nhà hàng Hoa");
    await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Ngọc Anh");
    await expect(preview(page).locator('[data-text-id="hero.bride"]')).toHaveText("Ngọc Anh");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
    await expect(page.getByLabel("Hiện ngày âm lịch Việt Nam")).toBeChecked();
  });
}

test("mobile information inputs stay inside the sheet during visual viewport changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  await openInformation(page);
  const input = page.getByLabel("Lời mở đầu", { exact: true });
  await input.focus();
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "height", { configurable: true, value: 460 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(() => page.locator(".editor-app").evaluate((node) => node.getBoundingClientRect().height)).toBe(460);
  await expect.poll(() => input.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    const panel = node.closest(".editor-panel-content")!.getBoundingClientRect();
    return bounds.top >= panel.top && bounds.bottom <= panel.bottom;
  })).toBe(true);
  const navigation = await page.locator(".editor-toolrail").boundingBox();
  expect(navigation!.y + navigation!.height).toBeLessThanOrEqual(460);
  await input.blur();
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "height", { configurable: true, value: 844 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(() => page.locator(".editor-app").evaluate((node) => node.getBoundingClientRect().height)).toBe(844);
});

for (const template of templates) {
  test(`${template.slug}: shared fields update without reloading preview`, async ({ page }) => {
    await page.goto(`/editor/${template.slug}`);
    await expect(preview(page).locator('[data-text-id="hero.bride"]')).toHaveCount(1);
    await openInformation(page);
    const frame = page.frames().find((item) => item.url().includes("editorPreview=true"))!;
    await frame.evaluate(() => { Reflect.set(window, "liveDraftDocument", document); });
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Anh");
    await page.getByLabel("Tên chú rể", { exact: true }).fill("Minh Quân");
    await page.getByLabel("Lời mở đầu", { exact: true }).fill("Hẹn gặp mọi người trong ngày vui!");
    for (const id of ["hero.bride", "couple:bride:name", "closing.bride"]) {
      await expect(preview(page).locator(`[data-text-id="${id}"]`)).toHaveText("Ngọc Anh");
    }
    for (const id of ["hero.groom", "couple:groom:name", "closing.groom"]) {
      await expect(preview(page).locator(`[data-text-id="${id}"]`)).toHaveText("Minh Quân");
    }
    const headline = preview(page).locator('[data-text-binding="headline"]');
    if (await headline.count()) await expect(headline.first()).toHaveText("Hẹn gặp mọi người trong ngày vui!");
    expect(await frame.evaluate(() => Reflect.get(window, "liveDraftDocument") === document)).toBe(true);
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("");
    await expect(preview(page).locator('[data-text-id="hero.bride"]')).toHaveText("");
  });
}

for (const width of [1440, 390]) {
  test(`live edits remain synchronized and saved at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/editor/dear-love");
    await openInformation(page);
    const bride = page.getByLabel("Tên cô dâu", { exact: true });
    await bride.fill("");
    await bride.pressSequentially("Ngoc Anh");
    await expect(preview(page).locator('[data-text-id="hero.bride"]')).toHaveText("Ngoc Anh");
    if (width < 768) {
      await page.getByRole("button", { name: "Thêm công cụ" }).click();
      await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    } else await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Âm nhạc", exact: true }).click();
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await expect(bride).toHaveValue("Ngoc Anh");
    const frame = page.frames().find((item) => item.url().includes("editorPreview=true"))!;
    await frame.locator('[data-text-id="hero.groom"]').evaluate((node) => {
      const owner = window.frameElement as HTMLIFrameElement;
      const scroll = owner.ownerDocument.querySelector(".editor-canvas-scroll")!;
      scroll.scrollTop = 0;
      node.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    const groom = preview(page).locator('[data-text-id="hero.groom"]');
    await expect(groom).toHaveAttribute("contenteditable", "plaintext-only");
    await groom.pressSequentially("Minh Quan");
    await expect(page.getByLabel("Tên chú rể", { exact: true })).toHaveValue("Minh Quan");
    await expect(preview(page).locator('[data-text-id="closing.groom"]')).toHaveText("Minh Quan");
    await groom.press("Enter");
    await groom.dispatchEvent("dblclick");
    await groom.fill("Không lưu");
    await expect(page.getByLabel("Tên chú rể", { exact: true })).toHaveValue("Không lưu");
    await groom.press("Escape");
    await expect(page.getByLabel("Tên chú rể", { exact: true })).toHaveValue("Minh Quan");
    await expect(bride).toHaveValue("Ngoc Anh");
    await saveDraft(page);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:draft:dear-love")!).groomName)).toBe("Minh Quan");
    await page.reload();
    await openInformation(page);
    await expect(bride).toHaveValue("Ngoc Anh");
    await expect(page.getByLabel("Tên chú rể", { exact: true })).toHaveValue("Minh Quan");
    await expect(preview(page).locator('[data-text-id="hero.groom"]')).toHaveText("Minh Quan");
  });
}

test("typing preserves the preview document, canvas position, media and running effects", async ({ page }) => {
  await page.addInitScript(observeAudio);
  await page.goto("/editor/dear-love");
  await openInformation(page);
  const frame = page.frames().find((item) => item.url().includes("editorPreview=true"))!;
  await expect(preview(page).locator('[data-text-id="closing.bride"]')).toHaveCount(1);
  await expect(preview(page).locator('[data-editor-section-highlight="true"]')).toHaveCount(0);
  await page.locator(".editor-canvas-scroll").evaluate((node) => {
    (node as HTMLElement).style.scrollBehavior = "auto";
    node.scrollTo({ top: 500, behavior: "instant" });
  });
  const before = await page.locator(".editor-canvas-scroll").evaluate((node) => node.scrollTop);
  await frame.evaluate(() => {
    Reflect.set(window, "liveDocumentMarker", document);
    Reflect.set(window, "liveEffectsMarker", document.querySelector(".invitation-theme"));
  });
  const audioCount = await page.evaluate(() => window.musicTestAudio?.length ?? 0);
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Anh");
  await expect(preview(page).locator('[data-text-id="closing.bride"]')).toHaveText("Ngọc Anh");
  expect(await page.locator(".editor-canvas-scroll").evaluate((node) => node.scrollTop)).toBe(before);
  expect(await frame.evaluate(() => Reflect.get(window, "liveDocumentMarker") === document &&
    Reflect.get(window, "liveEffectsMarker") === document.querySelector(".invitation-theme"))).toBe(true);
  expect(await page.evaluate(() => window.musicTestAudio?.length ?? 0)).toBe(audioCount);
});

test("standalone preview uses the latest valid edits", async ({ page, context }) => {
  await page.goto("/editor/dear-love");
  await openInformation(page);
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Anh");
  const popupPromise = context.waitForEvent("page");
  await page.getByRole("link", { name: "Xem trước", exact: true }).click();
  const popup = await popupPromise;
  await popup.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(popup.locator('[data-text-id="hero.bride"]')).toHaveText("Ngọc Anh");
});

test("date, lunar date and event settings remain synchronized while names are unsaved", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await openInformation(page);
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Ngọc Anh");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByLabel("Hiện ngày âm lịch Việt Nam").check();
  const lunar = preview(page).locator(".hero-lunar-date");
  await expect(lunar).toHaveCount(1);
  const original = await lunar.textContent();
  await openInformation(page);
  await page.getByLabel("Ngày giờ cưới chính").fill("2028-04-21T17:00");
  await page.getByRole("button", { name: "Lưu ngày cưới" }).click();
  await expect(preview(page).locator('[data-text-id="hero.date"]')).toContainText("2028");
  await expect(lunar).not.toHaveText(original!);
  const event = page.locator(".module-event-editor").first();
  await event.getByLabel("Tên địa điểm").fill("Nhà hàng Hoa");
  await event.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await expect(preview(page).locator('[data-text-binding^="event:"][data-text-binding$=":venue"]').first()).toHaveText("Nhà hàng Hoa");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Ngọc Anh");
});
