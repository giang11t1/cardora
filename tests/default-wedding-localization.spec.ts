import { expect, test, type Locator } from "@playwright/test";
import { templates } from "../src/lib/catalog";

async function selectLanguage(languages: Locator, name: "English" | "Vietnamese") {
  await languages.locator(".header-language-trigger").click();
  await languages.getByRole("button", { name: name === "Vietnamese" ? "Tiếng Việt" : name, exact: true }).click();
}

for (const template of templates) {
  test(`${template.slug} projects defaults into editor and preview without saving translations`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/editor/${template.slug}`);
    const tools = page.locator(".editor-toolrail");
    const languages = page.getByRole("group", { name: "Application language" }).first();
    const frame = page.frameLocator(".editor-preview-frame iframe");
    await frame.locator('.invitation-theme[data-editor-preview-hydrated="true"]').waitFor();
    await tools.getByRole("button", { name: "Thông tin", exact: true }).click();
    const event = page.locator(".module-event-editor").first();
    await expect(event.getByLabel("Tên sự kiện")).toHaveValue("Lễ vu quy");
    await selectLanguage(languages, "English");
    await expect(event.getByLabel("Event name")).toHaveValue("Bride's ceremony");
    await expect(event.getByLabel("Venue name")).toHaveValue("Bride's family home");
    await expect(frame.locator('[data-text-id="event:bride:title"]')).toHaveText("Bride's ceremony");
    await expect(frame.locator('[data-text-id="event:bride:venue"]')).toHaveText("Bride's family home");
    await expect(frame.locator('[data-text-id="story:meeting:title"]')).toHaveText("Our first meeting");
    await expect(frame.locator('[data-text-id="story:meeting:date"]')).toHaveText("June 2021");
    await expect(frame.locator('[data-text-id="story:journey:title"]')).toHaveText("Exploring the world together");
    await tools.getByRole("button", { name: "Photos", exact: true }).click();
    await expect(page.locator(".gallery-photo-list").first()).toContainText("A couple on their wedding day");
    await expect(page.getByRole("option", { name: /Template default ·/ })).toHaveCount(1);
    await expect(frame.locator('[data-text-id="gallery:photo-0:caption"]')).toHaveCSS("content", "normal");
    const placeholder = await frame.locator('[data-text-id="gallery:photo-0:caption"]').evaluate((node) => getComputedStyle(node, "::before").content);
    expect(placeholder).toBe('"Add photo caption"');
    await selectLanguage(languages, "Vietnamese");
    await expect(frame.locator('[data-text-id="story:meeting:title"]')).toHaveText("Lần đầu gặp gỡ");
    await expect(frame.locator('[data-text-id="event:bride:title"]')).toHaveText("Lễ vu quy");
  });
}

test("custom event and album text survive language switches and reload", async ({ page }) => {
  await page.goto("/editor/secret-garden");
  const tools = page.locator(".editor-toolrail");
  const languages = page.getByRole("group", { name: "Application language" }).first();
  const frame = page.frameLocator(".editor-preview-frame iframe");
  await frame.locator('.invitation-theme[data-editor-preview-hydrated="true"]').waitFor();
  await tools.getByRole("button", { name: "Thông tin", exact: true }).click();
  const event = page.locator(".module-event-editor").first();
  await event.getByLabel("Tên sự kiện").fill("Lễ của chúng mình");
  await event.getByLabel("Tên địa điểm").fill("Nhà riêng");
  await event.getByRole("button", { name: "Lưu buổi lễ" }).click();
  await tools.getByRole("button", { name: "Hình ảnh", exact: true }).click();
  const photo = page.locator(".module-photo-editor").first();
  await photo.locator("summary").click();
  await photo.getByLabel("Chú thích", { exact: true }).fill("Kỷ niệm riêng");
  await photo.getByLabel("Văn bản thay thế").fill("Ảnh của chúng mình");
  await selectLanguage(languages, "English");
  await expect(frame.locator('[data-text-id="event:bride:title"]')).toHaveText("Lễ của chúng mình");
  await expect(frame.locator('[data-text-id="event:bride:venue"]')).toHaveText("Nhà riêng");
  await expect(frame.locator('[data-text-id="gallery:photo-0:caption"]')).toHaveText("Kỷ niệm riêng");
  await page.reload();
  await expect(frame.locator('[data-text-id="event:bride:title"]')).toHaveText("Lễ của chúng mình");
  await expect(frame.locator('[data-text-id="gallery:photo-0:caption"]')).toHaveText("Kỷ niệm riêng");
  await tools.getByRole("button", { name: "Photos", exact: true }).click();
  await expect(page.locator(".gallery-photo-list")).toContainText("Kỷ niệm riêng");
  await selectLanguage(languages, "Vietnamese");
  await expect(frame.locator('[data-text-id="event:bride:title"]')).toHaveText("Lễ của chúng mình");
});

test("saving a legacy default in English retains canonical values across reload", async ({ page }) => {
  await page.goto("/editor/secret-garden");
  const tools = page.locator(".editor-toolrail");
  const languages = page.getByRole("group", { name: "Application language" }).first();
  await tools.getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.locator(".module-event-editor").first().getByRole("button", { name: "Lưu buổi lễ" }).click();
  await selectLanguage(languages, "English");
  const event = page.locator(".module-event-editor").first();
  await expect(event.getByLabel("Event name")).toHaveValue("Bride's ceremony");
  await event.getByRole("button", { name: "Save event" }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:secret-garden:v1")!));
  expect(saved.weddingEvents[0].title).toBe("Lễ vu quy");
  expect(saved.weddingEvents[0].venue).toBe("Tư gia nhà gái");
  await page.reload();
  await tools.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.locator(".module-event-editor").first().getByLabel("Event name")).toHaveValue("Bride's ceremony");
  await expect(page.frameLocator(".editor-preview-frame iframe").locator('[data-text-id="event:bride:title"]')).toHaveText("Bride's ceremony");
});

test("default gift text follows the locale without overwriting edits", async ({ page }) => {
  await page.goto("/editor/secret-garden");
  const tools = page.locator(".editor-toolrail");
  const languages = page.getByRole("group", { name: "Application language" }).first();
  await tools.getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
  const enabled = page.getByLabel("Bật phần quà mừng cưới");
  if (!await enabled.isChecked()) await enabled.check();
  await selectLanguage(languages, "English");
  const title = page.getByLabel("Gift box title");
  const message = page.getByLabel("Gift box message");
  await expect(title).toHaveValue("Send your love");
  await expect(message).toHaveValue(/Your presence is the greatest gift/);
  await message.fill("Lời nhắn riêng");
  await selectLanguage(languages, "Vietnamese");
  await expect(page.getByLabel("Lời nhắn hộp quà")).toHaveValue("Lời nhắn riêng");
  await selectLanguage(languages, "English");
  await expect(message).toHaveValue("Lời nhắn riêng");
});
