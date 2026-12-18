import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { demoReturnUrl, demoUrl } from "../src/lib/demo-navigation";
import { createWeddingDraft, draftRecordKey } from "../src/lib/wedding-drafts";
import { createInitialDraft } from "../src/lib/draft";
import { musicLibrary } from "../src/config/music-library";
import { activeCount, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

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

for (const width of [320, 1440]) test(`every public demo retains controls without publishing at ${width}px`, async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width, height: 900 });
  const paymentRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/payments\/(prepare|create)(?:\?|$)/.test(request.url())) paymentRequests.push(request.url());
  });
  for (const template of templates) {
    await page.goto(`/demo/${template.slug}?readOnly=true`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const header = page.locator(".demo-toolbar");
    await expect(header.getByRole("link", { name: "Quay lại" })).toHaveAttribute("href", `/templates/${template.slug}`);
    await expect(header.locator(".demo-title")).toContainText(`${template.name}Bản xem trước`);
    await expect(header.getByRole("link", { name: "Chỉnh sửa" })).toHaveAttribute("href", `/editor/${template.slug}`);
    await expect(page.getByRole("button", { name: /^(Xuất bản|Publish|Publishing)$/i })).toHaveCount(0);
    await expect(page.locator(".publishing-dialog")).toHaveCount(0);
    await expect(page.locator(".wedding-opening, .demo-envelope")).toHaveCount(0);
    const language = page.getByRole("group", { name: "Invitation language" });
    await language.getByRole("button", { name: "English" }).click();
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "en");
    await language.getByRole("button", { name: "Vietnamese" }).click();
    await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "vi");
    await page.locator("#events").scrollIntoViewIfNeeded();
    await expect(header).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page).toHaveURL(`/demo/${template.slug}?readOnly=true`);
  }
  expect(paymentRequests).toEqual([]);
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
  await expect(header.getByRole("button", { name: "Xuất bản", exact: true })).toHaveCount(0);
  await expect(demo.locator(".publishing-dialog")).toHaveCount(0);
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

test("demo retains native music and automatic playback controls", async ({ page }) => {
  await mockManagedMusic(page, musicLibrary.map((track) => track.id));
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
  await expect(page.locator(".demo-toolbar").getByRole("button", { name: "Xuất bản" })).toHaveCount(0);
  const y = await page.evaluate(() => window.scrollY);
  expect(await activeCount(page)).toBe(1);
  await expect(controls.getByRole("button", { name: "Tạm dừng tự cuộn" })).toBeVisible();
  await controls.getByRole("button", { name: "Tạm dừng tự cuộn" }).click();
  await controls.getByRole("button", { name: "Tiếp tục tự cuộn" }).click();
  await expect(controls.getByRole("button", { name: "Tạm dừng tự cuộn" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y);
  await advancing(page);
  await controls.getByRole("button", { name: "Tạm dừng tự cuộn" }).click();
  await expect(controls.getByRole("button", { name: "Tiếp tục tự cuộn" })).toBeVisible();
});

test("opening a public demo preserves existing invalid draft data", async ({ page }) => {
  await page.goto("/templates");
  await page.evaluate(() => localStorage.setItem("hy:draft:dear-love", '{"brideName":""}'));
  await page.goto("/demo/dear-love?readOnly=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".demo-toolbar").getByRole("button", { name: "Xuất bản" })).toHaveCount(0);
  await expect(page.locator(".publishing-dialog")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("hy:draft:dear-love"))).toBe('{"brideName":""}');
});

test("mobile Demo header fits 320px and embedded previews remain header-free", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/demo/secret-garden?readOnly=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const header = page.locator(".demo-toolbar");
  await expect(header.getByRole("link", { name: "Quay lại" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Chỉnh sửa" })).toBeVisible();
  await expect(header.getByRole("button", { name: "Xuất bản" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: testInfo.outputPath("demo-header-mobile.png") });
  await page.goto("/templates/secret-garden");
  await expect(page.frameLocator(".detail-live-preview:visible iframe").locator(".demo-toolbar")).toHaveCount(0);
});
