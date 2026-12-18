import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { applicationDictionary } from "../src/lib/i18n/application-dictionary";
import { invitationDictionary } from "../src/lib/i18n/invitation-dictionary";
import { editorDictionary } from "../src/lib/i18n/editor-dictionary";
import { observeAudio, mockManagedMusic, advancing, audioState } from "./wedding-music-fixture";

const editorText = { ...applicationDictionary, ...editorDictionary };
const appSwitcher = (page: Page) => page.getByRole("group", { name: "Application language", exact: true }).first();
const invitationSwitcher = (page: Page) => page.getByRole("group", { name: "Invitation language", exact: true });
async function applicationEnglish(page: Page) {
  if (page.url().includes("/editor/")) await page.frameLocator(".editor-preview-frame iframe").locator('.invitation-theme[data-editor-preview-hydrated="true"]').waitFor();
  const headerTrigger = appSwitcher(page).locator(".header-language-trigger");
  if (await headerTrigger.count()) await headerTrigger.click();
  await appSwitcher(page).getByRole("button", { name: "English", exact: true }).click();
  if (await headerTrigger.count()) await expect(headerTrigger).toHaveText("EN");
  else await expect(appSwitcher(page).getByRole("button", { name: "English", exact: true })).toHaveAttribute("aria-pressed", "true");
}

for (const width of [390, 1440]) test(`application language persists without route changes at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/");
  const original = page.url();
  await applicationEnglish(page);
  expect(page.url()).toBe(original);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("group", { name: "Application language", exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: applicationDictionary["Tạo thiệp miễn phí"], exact: true }).first()).toBeVisible();
  for (const route of ["/templates", "/pricing", "/dang-nhap", "/tai-khoan", "/thiep-cua-toi"]) {
    await page.goto(route);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await page.evaluate(() => localStorage.getItem("cardora:application-locale"))).toBe("en");
  }
  await page.goto("/templates/dear-love");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(appSwitcher(page).locator(".header-language-trigger")).toHaveText("EN");
  expect((await page.context().cookies()).find((cookie) => cookie.name === "cardora_locale")?.value).toBe("en");
});

test("editor switches in place with unsaved names, iframe state and adjustment session intact", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Locale Bride");
  const frame = page.frameLocator(".editor-preview-frame iframe");
  await frame.locator('.invitation-theme[data-editor-preview-hydrated="true"]').waitFor();
  const child = page.frames().find((item) => item.url().includes("editorPreview=true"))!;
  await child.evaluate(() => { Reflect.set(window, "localeDocument", document); });
  const scroll = page.locator(".editor-canvas-scroll");
  await scroll.evaluate((element) => { element.scrollTop = 300; });
  const position = await scroll.evaluate((element) => element.scrollTop);
  const url = page.url();
  await applicationEnglish(page);
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-viewing-locale", "en");
  await expect(frame.locator('[data-text-id="hero.bride"]')).toHaveText("Locale Bride");
  await expect(page.getByLabel(editorText["Tên cô dâu"], { exact: true })).toHaveValue("Locale Bride");
  expect(page.url()).toBe(url);
  expect(await child.evaluate(() => Reflect.get(window, "localeDocument") === document)).toBe(true);
  expect(Math.abs(await scroll.evaluate((element) => element.scrollTop) - position)).toBeLessThanOrEqual(40);
  await expect(frame.getByRole("group", { name: "Invitation language" })).toHaveCount(0);
});

for (const template of templates) test(`${template.slug}: guest language is independent and preserves scroll, custom content and data`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto(`/demo/${template.slug}?readOnly=true`);
  await expect(invitationSwitcher(page).getByRole("button", { name: "English", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Open invitation", exact: true }).click();
  const root = page.locator(".invitation-theme");
  await expect(root).toHaveAttribute("data-viewing-locale", "en");
  await invitationSwitcher(page).getByRole("button", { name: "Vietnamese", exact: true }).click();
  await expect(root).toHaveAttribute("data-viewing-locale", "vi");
  const groom = await root.locator('[data-text-id="hero.groom"]').first().textContent();
  const heading = root.locator('[data-text-id="gallery.heading"]');
  const original = await heading.textContent();
  await heading.evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + scrollY, behavior: "instant" }));
  const before = await page.evaluate(() => ({ scroll: scrollY, storage: JSON.stringify(localStorage), url: location.href }));
  await invitationSwitcher(page).getByRole("button", { name: "English", exact: true }).click();
  await expect(root).toHaveAttribute("lang", "en");
  await expect(heading).toHaveText(invitationDictionary[original!.trim()]);
  await expect(root.locator('[data-text-id="hero.groom"]').first()).toHaveText(groom!);
  const after = await page.evaluate(() => ({ scroll: scrollY, storage: JSON.stringify(localStorage), url: location.href }));
  expect(after).toEqual(before);
  expect(await page.evaluate(() => localStorage.getItem("cardora:application-locale"))).toBe("en");
  await invitationSwitcher(page).getByRole("button", { name: "Vietnamese", exact: true }).click();
  await expect(heading).toHaveText(original!);
});

test("invitation switches preserve an RSVP draft and running audio", async ({ page }) => {
  await page.addInitScript(observeAudio);
  await mockManagedMusic(page, ["demo:cham-em-mot-doi"]);
  await page.goto("/demo/dear-love?readOnly=true");
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  const form = page.locator("#rsvp .wedding-form");
  await form.getByLabel("Họ và tên", { exact: true }).fill("Guest Locale");
  const music = page.locator(".wedding-music-toggle");
  await expect(music).toHaveAttribute("aria-busy", "false");
  if (await music.getAttribute("aria-pressed") !== "true") await music.click();
  await advancing(page);
  const audio = (await audioState(page))!;
  await invitationSwitcher(page).getByRole("button", { name: "English", exact: true }).click();
  await expect(form.getByLabel(invitationDictionary["Họ và tên"], { exact: true })).toHaveValue("Guest Locale");
  await advancing(page);
  expect((await audioState(page))!.src).toBe(audio.src);
  expect((await audioState(page))!.time).toBeGreaterThan(audio.time);
});

test("switching application language keeps an unconfirmed image adjustment, then apply and reload persist it", async ({ page }) => {
  await page.goto("/editor/dear-love");
  const frame = page.frameLocator(".editor-preview-frame iframe");
  await frame.locator('.invitation-theme[data-editor-preview-hydrated="true"]').waitFor();
  await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await page.getByRole("button", { name: "Xem ảnh 1 trong album", exact: true }).click();
  await frame.getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await page.getByRole("slider", { name: "Thu phóng ảnh" }).fill("180");
  await appSwitcher(page).locator(".header-language-trigger").evaluate((button: HTMLButtonElement) => button.click());
  await appSwitcher(page).getByRole("button", { name: "English", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-viewing-locale", "en");
  await expect(dialog.locator("output")).toHaveText("180%");
  await dialog.getByRole("button", { name: editorText["Hoàn tất"], exact: true }).click();
  const transform = () => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).imageTransforms["gallery:photo-0"]);
  await expect.poll(async () => (await transform())?.scale).toBe(1.8);
  const saved = await transform();
  await page.reload();
  expect(await transform()).toEqual(saved);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

for (const width of [320, 375, 390, 430]) test(`English editor controls stay inside the mobile sheet at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto("/editor/dear-love");
  await applicationEnglish(page);
  await page.locator(".editor-toolrail").getByRole("button", { name: editorText["Thông tin"], exact: true }).click();
  const panel = page.locator(".editor-panel-content");
  await expect(page.getByLabel(editorText["Tên cô dâu"], { exact: true })).toBeVisible();
  expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.locator(".editor-app").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const save = panel.getByRole("button", { name: editorText["Lưu buổi lễ"], exact: true }).last();
  await save.scrollIntoViewIfNeeded();
  const bottom = (await save.boundingBox())!;
  const rail = (await page.locator(".editor-toolrail").boundingBox())!;
  expect(bottom.y + bottom.height).toBeLessThanOrEqual(rail.y + 1);
});
