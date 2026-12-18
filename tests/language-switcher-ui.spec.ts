import { expect, test, type Locator } from "@playwright/test";
import { templates } from "../src/lib/catalog";

async function expectNoOverlap(a: Locator, b: Locator) {
  const first = await a.boundingBox(), second = await b.boundingBox();
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  expect(first!.x + first!.width <= second!.x || second!.x + second!.width <= first!.x ||
    first!.y + first!.height <= second!.y || second!.y + second!.height <= first!.y).toBe(true);
}

for (const width of [320, 390, 1440]) test(`editor dropdown supports selection and keyboard at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/editor/dear-love");
  const group = page.getByRole("group", { name: "Application language" });
  const trigger = group.locator(".header-language-trigger");
  await expect(trigger).toContainText("VI");
  await expect(trigger.locator("svg.language-flag")).toHaveCount(1);
  const box = (await trigger.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(width <= 767 ? 44 : 36);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  await expectNoOverlap(group, page.locator(".editor-preview-button:visible"));
  await trigger.click();
  await expect(group.getByRole("button", { name: "Tiếng Việt", exact: true })).toHaveAttribute("aria-pressed", "true");
  const menu = (await group.locator(".header-language-panel").boundingBox())!;
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(width);
  await expect(group.locator(".header-language-panel svg.language-flag")).toHaveCount(2);
  await group.getByRole("button", { name: "English", exact: true }).click();
  await expect(trigger).toContainText("EN");
  await expect(page.frameLocator(".editor-preview-frame iframe").locator(".invitation-theme")).toHaveAttribute("lang", "en");
  await trigger.click();
  await expect(group.getByRole("button", { name: "English", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toBeFocused();
});

for (const width of [320, 1440]) test(`all demos keep segmented language controls clear at ${width}px`, async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const template of templates) {
    await page.goto(`/demo/${template.slug}?readOnly=true`);
    const group = page.getByRole("group", { name: "Invitation language" });
    const vi = group.getByRole("button", { name: "Vietnamese" });
    const en = group.getByRole("button", { name: "English" });
    await expect(vi).toHaveAttribute("aria-pressed", "true");
    await expect(group.locator("svg.language-flag")).toHaveCount(2);
    const bounds = (await group.boundingBox())!;
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.x).toBeGreaterThan(width / 2);
    expect((await vi.boundingBox())!.height).toBeGreaterThanOrEqual(width < 768 ? 44 : 30);
    await en.click();
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "en");
    await page.getByRole("button", { name: "Open invitation", exact: true }).click();
    await expect(en).toHaveAttribute("aria-pressed", "true");
    await expectNoOverlap(group, page.locator(".demo-toolbar"));
    const music = page.locator(".wedding-music-toggle:visible");
    if (await music.count()) await expectNoOverlap(group, music);
    await vi.click();
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "vi");
  }
});
