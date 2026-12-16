import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { publishingPackages } from "../src/config/publishing-packages";
import { demoReturnUrl, demoUrl } from "../src/lib/demo-navigation";
import { createWeddingDraft, draftRecordKey } from "../src/lib/wedding-drafts";
import { createInitialDraft } from "../src/lib/draft";
import { activeCount, advancing, observeAudio } from "./wedding-music-fixture";

test("return routes accept only the current internal Detail or Editor", () => {
  const id = "53ef97d2-5a17-46d1-8ac5-aa766ebac42e";
  for (const value of ["https://example.com/editor/dear-love", "//example.com", "/\\example.com", "/editor/hy-su", "/templates/hy-su", "/editor/dear-love/../hy-su", "/%2f%2fexample.com", "javascript:alert(1)", "/editor/dear-love\n"]) {
    expect(demoReturnUrl(value, "dear-love")).toBe("/templates/dear-love");
  }
  expect(demoReturnUrl(null, "dear-love")).toBe("/templates/dear-love");
  expect(demoReturnUrl("/editor/dear-love#customize", "dear-love")).toBe("/editor/dear-love#customize");
  expect(demoReturnUrl(`/editor/${id}?view=mobile#customize`, "dear-love", id)).toBe(`/editor/${id}?view=mobile#customize`);
  expect(demoReturnUrl("/editor/dear-love", "dear-love", id)).toBe("/templates/dear-love");
});

test("every standalone template shares the sticky header and existing publishing dialog", async ({ page }) => {
  for (const template of templates) {
    await page.goto(`/demo/${template.slug}?readOnly=true`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const header = page.locator(".demo-toolbar");
    await expect(header.getByRole("link", { name: "Quay lại" })).toHaveAttribute("href", `/templates/${template.slug}`);
    await expect(header.locator(".demo-title")).toContainText(`${template.name}Bản xem trước`);
    await expect(header.getByRole("link", { name: "Chỉnh sửa" })).toHaveAttribute("href", `/editor/${template.slug}`);
    await expect(page.locator(".wedding-opening, .demo-envelope")).toHaveCount(0);
    await page.locator("#events").scrollIntoViewIfNeeded();
    const position = await page.evaluate(() => window.scrollY);
    await expect(header).toBeInViewport();
    const publish = await header.getByRole("button", { name: "Xuất bản" }).boundingBox();
    await page.mouse.click(publish!.x + publish!.width / 2, publish!.y + publish!.height / 2);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveClass("publishing-dialog");
    await expect(dialog.locator(".publishing-plan")).toHaveCount(publishingPackages.length);
    await expect(dialog).toContainText("Thanh toán chưa khả dụng");
    await expect(dialog.getByRole("button", { name: "Thanh toán chưa khả dụng" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(position);
    await expect(page).toHaveURL(`/demo/${template.slug}?readOnly=true`);
  }
});

test("Detail, direct and invalid contexts return to the matching Detail", async ({ page }) => {
  await page.goto("/templates/dear-love");
  await page.locator(".detail-actions:visible").getByRole("link", { name: "Mở demo trực tiếp" }).click();
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.locator(".demo-toolbar").getByRole("link", { name: "Quay lại" }).click();
  await expect(page).toHaveURL("/templates/dear-love");
  await page.goto(`/demo/just-married?returnTo=${encodeURIComponent("//example.com")}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.locator(".demo-toolbar").getByRole("link", { name: "Quay lại" }).click();
  await expect(page).toHaveURL("/templates/just-married");
});

test("draft Demo back and edit retain the same Editor, uploaded background and presentation", async ({ page }) => {
  const template = templates.find((item) => item.slug === "just-married")!;
  const draft = createWeddingDraft(template, { getItem: () => null, setItem: () => {} });
  const fields = createInitialDraft(draft.wedding);
  fields.brideName = "Thiệp riêng được giữ";
  await page.goto("/templates");
  await page.evaluate(({ draft, fields, key }) => {
    localStorage.setItem(key, JSON.stringify(draft));
    localStorage.setItem(`hy:draft:${draft.id}`, JSON.stringify(fields));
  }, { draft, fields, key: draftRecordKey(draft.id) });
  await page.goto(`/editor/${draft.id}`);
  const editor = page.locator(".editor-app:visible");
  await editor.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa" }).click();
  const chooser = page.waitForEvent("filechooser");
  await editor.getByRole("region", { name: "Ảnh nền trang bìa" }).getByRole("button", { name: "Thay ảnh nền", exact: true }).click();
  await (await chooser).setFiles("public/images/flowers.jpg");
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  await expect(preview.locator('[data-invitation-image-id="hero-background"] img')).toHaveAttribute("src", /^blob:/);
  const saved = await page.evaluate((id) => localStorage.getItem(`hy:invitation-images:${id}:v1`), draft.id);
  const popup = page.waitForEvent("popup");
  await editor.getByRole("link", { name: "Xem trước", exact: true }).click();
  const demo = await popup;
  await expect(demo.locator("h1:visible")).toContainText(fields.brideName);
  await expect(demo.locator('.wedding-opening [data-invitation-image-id="hero-background"] img')).toHaveAttribute("src", /^blob:/);
  await demo.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const header = demo.locator(".demo-toolbar");
  await expect(header.getByRole("link", { name: "Quay lại" })).toHaveAttribute("href", `/editor/${draft.id}`);
  await expect(header.getByRole("link", { name: "Chỉnh sửa" })).toHaveAttribute("href", `/editor/${draft.id}`);
  await header.getByRole("button", { name: "Xuất bản", exact: true }).click();
  await expect(demo.getByRole("dialog")).toHaveClass("publishing-dialog");
  await demo.getByRole("dialog").getByRole("button", { name: "Đóng", exact: true }).click();
  await header.getByRole("link", { name: "Chỉnh sửa" }).click();
  await expect(demo).toHaveURL(`/editor/${draft.id}`);
  await expect(demo.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible').locator("h1")).toContainText(fields.brideName);
  expect(await demo.evaluate((id) => localStorage.getItem(`hy:invitation-images:${id}:v1`), draft.id)).toBe(saved);
  await demo.goto(demoUrl(template.slug, { draftId: draft.id, returnTo: `/editor/${draft.id}` }));
  await demo.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await demo.locator(".demo-toolbar").getByRole("link", { name: "Quay lại" }).click();
  await expect(demo).toHaveURL(`/editor/${draft.id}`);
  await demo.close();
});

test("publishing retains native music, scroll position and automatic playback state", async ({ page }) => {
  await page.addInitScript(observeAudio);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/demo/dear-love?autoPreview=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect.poll(() => page.evaluate(() => window.musicTestAudio?.some((audio) => audio.readyState >= 2))).toBe(true);
  const music = page.locator(".wedding-music-toggle");
  await expect(music).toHaveAttribute("aria-busy", "false");
  if (await music.getAttribute("aria-pressed") !== "true") await music.click();
  await advancing(page);
  const controls = page.getByRole("group", { name: "Điều khiển bản xem trước" });
  await expect(controls.getByRole("button", { name: "Tạm dừng tự cuộn" })).toBeVisible();
  await page.locator(".demo-toolbar").getByRole("button", { name: "Xuất bản" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const y = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  expect(await activeCount(page)).toBe(1);
  await dialog.getByRole("button", { name: /^Basic/ }).click();
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  await expect(controls.getByRole("button", { name: "Tạm dừng tự cuộn" })).toBeVisible();
  await controls.getByRole("button", { name: "Tạm dừng tự cuộn" }).click();
  await controls.getByRole("button", { name: "Tiếp tục tự cuộn" }).click();
  await expect(controls.getByRole("button", { name: "Tạm dừng tự cuộn" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y);
  await advancing(page);
  await controls.getByRole("button", { name: "Tạm dừng tự cuộn" }).click();
  await page.locator(".demo-toolbar").getByRole("button", { name: "Xuất bản" }).click();
  await page.getByRole("dialog").press("Escape");
  await expect(controls.getByRole("button", { name: "Tiếp tục tự cuộn" })).toBeVisible();
});

test("storage validation blocks Demo publishing without resetting invalid data", async ({ page }) => {
  await page.goto("/templates");
  await page.evaluate(() => localStorage.setItem("hy:draft:dear-love", '{"brideName":""}'));
  await page.goto("/demo/dear-love?readOnly=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.locator(".demo-toolbar").getByRole("button", { name: "Xuất bản" }).click();
  await expect(page.locator(".demo-publishing-error")).toContainText("Chưa thể tiếp tục");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("hy:draft:dear-love"))).toBe('{"brideName":""}');
});

test("mobile Demo header fits 320px and embedded previews remain header-free", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/demo/secret-garden?readOnly=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const header = page.locator(".demo-toolbar");
  await expect(header.getByRole("link", { name: "Quay lại" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Chỉnh sửa" })).toBeVisible();
  await expect(header.getByRole("button", { name: "Xuất bản" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: testInfo.outputPath("demo-header-mobile.png") });
  await page.goto("/templates/secret-garden");
  await expect(page.frameLocator(".detail-live-preview:visible iframe").locator(".demo-toolbar")).toHaveCount(0);
});
