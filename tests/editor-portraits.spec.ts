import { expect, test } from "@playwright/test";
import { createArtwork } from "../src/lib/atelier";

test("Just Married replaces independently selected invitation photos and restores them in preview", async ({ page }, testInfo) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(frame.locator("#editor-image-toolbar")).toHaveCount(1);
  const replace = async (id: string, file: string) => {
    const target = frame.locator(`[data-invitation-image-id="${id}"]`);
    await target.scrollIntoViewIfNeeded();
    await target.click();
    await expect(target).toHaveAttribute("data-editor-selected", "true");
    await expect(frame.locator("#editor-image-handles")).toBeVisible();
    if (id === "groom") await page.screenshot({ path: testInfo.outputPath("selected-groom.png") });
    const chooser = page.waitForEvent("filechooser");
    await frame.getByRole("button", { name: "Đổi ảnh" }).click();
    await (await chooser).setFiles(file);
    await expect(target.locator("img")).toHaveAttribute("src", /^blob:/);
  };
  await replace("groom", "public/images/flowers.jpg");
  const groomSrc = await frame.locator('[data-invitation-image-id="groom"] img').getAttribute("src");
  await replace("bride", "public/images/table.jpg");
  expect(await frame.locator('[data-invitation-image-id="groom"] img').getAttribute("src")).toBe(groomSrc);
  await replace("story-0", "public/images/ceremony.jpg");
  await replace("hero", "public/images/wedding-hero.jpg");
  await page.screenshot({ path: testInfo.outputPath("replaced-hero.png") });
  const hero = frame.locator('[data-invitation-image-id="hero"] img');
  const heroBefore = await hero.getAttribute("src");
  const badFile = page.waitForEvent("filechooser");
  await frame.getByRole("button", { name: "Đổi ảnh" }).click();
  await (await badFile).setFiles({ name: "invalid.jpg", mimeType: "image/jpeg", buffer: Buffer.from("invalid") });
  await expect(app.getByRole("status").filter({ hasText: "Nội dung ảnh không khớp" })).toBeVisible();
  expect(await hero.getAttribute("src")).toBe(heroBefore);
  const tools = app.getByRole("complementary", { name: "Bảng công cụ" });
  await tools.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect(hero).not.toHaveAttribute("src", /^blob:/);
  await tools.getByRole("button", { name: "Làm lại", exact: true }).click();
  await expect(hero).toHaveAttribute("src", /^blob:/);
  await app.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
  await app.getByRole("button", { name: "Phóng to" }).click();
  const outerScroll = await page.evaluate(() => window.scrollY);
  await app.getByRole("button", { name: "Xem Chân dung chú rể" }).click();
  await expect(frame.locator('[data-invitation-image-id="groom"]')).toHaveAttribute("data-editor-selected", "true");
  await expect.poll(() => frame.locator('[data-invitation-image-id="groom"]').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.top < window.innerHeight && rect.bottom > 0;
  })).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(outerScroll);
  await page.reload();
  for (const id of ["hero", "groom", "bride", "story-0"]) await expect(frame.locator(`[data-invitation-image-id="${id}"] img`)).toHaveAttribute("src", /^blob:/);
  const preview = await page.context().newPage();
  await preview.goto("/demo/just-married");
  for (const id of ["hero", "groom", "bride", "story-0"]) {
    await expect(preview.locator(`[data-invitation-image-id="${id}"] img`)).toHaveAttribute("src", /^blob:/);
  }
  await expect(preview.locator("#editor-image-toolbar, #editor-image-handles")).toHaveCount(0);
  await preview.close();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  await app.getByRole("button", { name: "Chọn Chân dung chú rể" }).click();
  await app.getByRole("complementary", { name: "Bảng công cụ" }).getByRole("button", { name: "Khôi phục ảnh mặc định" }).click();
  await expect(frame.locator('[data-invitation-image-id="groom"] img')).not.toHaveAttribute("src", /^blob:/);
  await expect(frame.locator('[data-invitation-image-id="bride"] img')).toHaveAttribute("src", /^blob:/);
});

test("saved artwork cover accepts direct local replacement", async ({ page }) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await page.evaluate((artwork) => localStorage.setItem("hy:artwork:just-married:v1", JSON.stringify(artwork)), createArtwork());
  await page.reload();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa" }).click();
  await app.getByRole("button", { name: "Dùng trang bìa của mẫu" }).click();
  await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".journey-hero")).toBeVisible();
  await app.getByRole("button", { name: "Dùng lại trang bìa cũ" }).click();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const target = frame.locator('[data-invitation-image-id="cover"]');
  await target.click();
  const chooser = page.waitForEvent("filechooser");
  await frame.getByRole("button", { name: "Đổi ảnh" }).click();
  await (await chooser).setFiles("public/images/flowers.jpg");
  await expect(target.locator("img")).toHaveAttribute("src", /^blob:/);
  await page.reload();
  await expect(frame.locator('[data-invitation-image-id="cover"] img')).toHaveAttribute("src", /^blob:/);
});

test("double clicking a photo opens adjustment with explicit replacement", async ({ page }) => {
  await page.goto("/editor/just-married");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(frame.locator("#editor-image-toolbar")).toHaveCount(1);
  const bride = frame.locator('[data-invitation-image-id="bride"]');
  await bride.scrollIntoViewIfNeeded();
  await bride.dblclick();
  const adjustment = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
  await expect(adjustment).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await adjustment.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
  await (await chooser).setFiles("public/images/table.jpg");
  await expect(bride.locator("img")).toHaveAttribute("src", /^blob:/);
});

test("each template allows direct hero, portrait and story replacement", async ({ page }) => {
  test.setTimeout(120000);
  for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
    await page.goto(`/editor/${slug}`);
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await expect(frame.locator("#editor-image-toolbar")).toHaveCount(1);
    for (const id of ["hero", "groom", "bride", "story-0"]) {
      const target = frame.locator(`[data-invitation-image-id="${id}"]`);
      await target.scrollIntoViewIfNeeded();
      await target.click({ timeout: 8000 });
      await expect(target).toHaveAttribute("data-editor-selected", "true");
      const chooser = page.waitForEvent("filechooser");
      await frame.getByRole("button", { name: "Đổi ảnh" }).click();
      await (await chooser).setFiles("public/images/flowers.jpg");
      await expect(target.locator("img")).toHaveAttribute("src", /^blob:/);
    }
  }
});
