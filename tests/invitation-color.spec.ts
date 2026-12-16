import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`invitation palette updates immediately and resets at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/editor/hy-su");
    const app = page.locator(".editor-app:visible");
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    const root = preview.locator(".invitation-theme");
    const canvas = app.locator(".editor-canvas-scroll");
    const nav = app.getByRole("navigation", { name: "Công cụ thiết kế" });
    await expect(root).not.toHaveAttribute("data-custom-palette");
    await expect(root).toHaveAttribute("data-editor-preview-hydrated", "true");
    await expect.poll(() => root.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("");
    const defaultBackground = await root.evaluate((el) => getComputedStyle(el).backgroundColor);
    const initialImage = await preview.locator(".wedding-hero img").first().evaluate((el: HTMLImageElement) => el.src);
    await app.getByRole("button", { name: "Thu nhỏ" }).click();
    const zoom = await app.getByRole("button", { name: "Đặt lại thu phóng" }).textContent();
    await nav.getByRole("button", { name: "Trang bìa", exact: true }).click();
    const sidebar = app.getByRole("complementary", { name: "Bảng công cụ" });
    const picker = sidebar.getByLabel("Chọn màu tùy chỉnh");
    await canvas.evaluate((el) => { el.scrollTop = 300; });
    const scroll = await canvas.evaluate((el) => el.scrollTop);
    for (const color of ["#b21f32", "#68753b", "#142e57", "#f7b8cc", "#a890cb", "#20ef32"]) {
      await picker.fill(color);
      await expect(root).toHaveAttribute("data-custom-palette", "true");
      await expect.poll(() => root.evaluate((el) => el.style.getPropertyValue("--invitation-primary"))).toBe(color);
      await expect(sidebar.getByLabel("Mã màu HEX")).toHaveValue(color.toUpperCase());
      expect(await preview.locator(".wedding-hero img").first().evaluate((el: HTMLImageElement) => el.src)).toBe(initialImage);
    }

    expect(await canvas.evaluate((el) => el.scrollTop)).toBe(scroll);
    expect(await app.getByRole("button", { name: "Đặt lại thu phóng" }).textContent()).toBe(zoom);
    await page.reload();
    await expect(root).toHaveAttribute("data-custom-palette", "true");
    await expect.poll(() => root.evaluate((el) => el.style.getPropertyValue("--invitation-primary"))).toBe("#20ef32");
    await nav.getByRole("button", { name: "Trang bìa", exact: true }).click();
    await sidebar.getByRole("button", { name: "Khôi phục màu ban đầu" }).click();
    await expect(root).not.toHaveAttribute("data-custom-palette");
    await expect.poll(() => root.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(defaultBackground);
  });
}

test("custom palette reaches invitation modules and the full preview", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/hy-su");
  const app = page.locator(".editor-app:visible");
  const nav = app.getByRole("navigation", { name: "Công cụ thiết kế" });
  const sidebar = app.getByRole("complementary", { name: "Bảng công cụ" });
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await nav.getByRole("button", { name: "Quà mừng cưới" }).click();
  await sidebar.getByLabel("Bật phần quà mừng cưới").check();
  await nav.getByRole("button", { name: "Trang bìa", exact: true }).click();
  await sidebar.getByLabel("Mã màu HEX").fill("#142e57");
  const root = preview.locator(".invitation-theme");
  await expect(root).toHaveAttribute("data-custom-palette", "true");
  await expect(preview.locator(".wedding-gift-box")).toHaveCount(1);
  const colors = await root.evaluate((el) => {
    const color = (selector: string, property: "color" | "backgroundColor") => getComputedStyle(el.querySelector(selector)!).getPropertyValue(property === "color" ? "color" : "background-color");
    const style = getComputedStyle(el);
    return {
      primary: style.getPropertyValue("--invitation-primary").trim(),
      heading: color(".wedding-calendar h2", "color"),
      countdown: color(".countdown-grid strong", "color"),
      background: color(".story-section", "backgroundColor"),
      gift: getComputedStyle(el.querySelector(".wedding-gift-box")!).getPropertyValue("--gift-paper").trim(),
    };
  });
  expect(colors.primary).toBe("#142e57");
  expect(colors.heading).toBe(colors.countdown);
  expect(colors.background).not.toBe("rgba(0, 0, 0, 0)");
  expect(colors.gift).toBe("#142e57");
  const demo = await page.context().newPage();
  await demo.goto("/demo/hy-su?autoPreview=true&freshEditor=true");
  await expect(demo.locator(".invitation-theme")).toHaveAttribute("data-custom-palette", "true");
  await expect.poll(() => demo.locator(".invitation-theme").evaluate((el) => el.style.getPropertyValue("--invitation-primary"))).toBe("#142e57");
  await demo.close();
});

test("custom colors reach headings and calendars across all template covers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
    await page.goto(`/editor/${slug}`);
    const app = page.locator(".editor-app:visible");
    const sidebar = app.getByRole("complementary", { name: "Bảng công cụ" });
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    await sidebar.getByLabel("Chọn màu tùy chỉnh").fill("#142e57");
    await expect(preview.locator(".invitation-theme")).toHaveAttribute("data-custom-palette", "true");
    await expect(preview.locator(".wedding-hero")).toBeAttached();
    await expect(preview.locator(".wedding-calendar h2").first()).toHaveCSS("color", "rgb(20, 46, 87)");
    await expect(preview.locator(".countdown-grid strong").first()).toHaveCSS("color", "rgb(20, 46, 87)");
  }
});

for (const width of [1440, 390]) {
  test(`Cover contains the color controls without overlapping at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/editor/hy-su");
    const app = page.locator(".editor-app:visible");
    const nav = app.getByRole("navigation", { name: "Công cụ thiết kế" });
    const sidebar = app.getByRole("complementary", { name: "Bảng công cụ" });
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    const root = preview.locator(".invitation-theme");
    if (width === 1440) await app.getByRole("button", { name: "Máy tính", exact: true }).click();
    await expect(root).toHaveAttribute("data-editor-preview-hydrated", "true");
    await nav.getByRole("button", { name: "Trang bìa", exact: true }).press("Enter");
    const palette = sidebar.getByRole("region", { name: "Màu chủ đạo của thiệp" });
    const settings = sidebar.getByRole("region", { name: "Ảnh nền trang bìa" });
    await expect(palette).toContainText("Son truyền thống");
    await expect(palette.getByRole("button", { name: "Son truyền thống" })).toHaveAttribute("aria-pressed", "true");
    await expect(palette.locator(".resolved-color")).toHaveCount(0);
    await expect(palette.locator(".editor-palette-row .resolved-palette-name")).toHaveText("Son truyền thống");
    await expect(preview.locator(".hero-background img")).toHaveCount(0);
    const image = await preview.locator(".traditional-hero-photo img").evaluate((el: HTMLImageElement) => el.src);
    await root.evaluate((el) => { el.dataset.themeTestMarker = "unchanged"; });
    for (const color of ["#68753b", "#142e57", "#f7b8cc", "#a890cb"]) {
      await palette.getByLabel("Chọn màu tùy chỉnh").fill(color);
      await expect(root).toHaveAttribute("data-custom-palette", "true");
      await expect.poll(() => root.evaluate((el) => el.style.getPropertyValue("--invitation-primary"))).toBe(color);
      await expect(palette).toContainText("Màu tùy chỉnh");
      await expect(palette.locator('button[aria-pressed="true"]')).toHaveCount(0);
      await expect(palette.locator(".editor-palette-row .resolved-palette-name")).toHaveText("Màu tùy chỉnh");
      expect(await preview.locator(".traditional-hero-photo img").evaluate((el: HTMLImageElement) => el.src)).toBe(image);
    }
    await expect(root).toHaveAttribute("data-theme-test-marker", "unchanged");
    const paletteBounds = await palette.boundingBox();
    const headingBounds = await settings.getByRole("heading", { name: "Ảnh nền trang bìa" }).boundingBox();
    expect(headingBounds!.y - (paletteBounds!.y + paletteBounds!.height)).toBeGreaterThanOrEqual(12);
    expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`cover-palette-${width}.png`), animations: "disabled" });

    await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
    await sidebar.getByRole("button", { name: /Chọn mẫu & cá nhân hóa/ }).click();
    await expect(sidebar.getByLabel("Chọn màu tùy chỉnh")).toHaveCount(0);
    await expect(sidebar.getByLabel("Mã màu HEX")).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Khôi phục màu ban đầu" })).toHaveCount(0);
    await sidebar.getByLabel("Tên cô dâu", { exact: true }).fill("Lan Chi");
    await nav.getByRole("button", { name: "Trang bìa", exact: true }).press("Enter");
    await expect(palette.getByLabel("Chọn màu tùy chỉnh")).toHaveValue("#a890cb");
    await palette.getByLabel("Mã màu HEX").fill("#XYZ");
    await palette.getByLabel("Mã màu HEX").blur();
    await expect(palette.getByRole("alert")).toContainText("6 ký tự HEX");
    await expect(root).toHaveAttribute("data-custom-palette", "true");
    await expect.poll(() => root.evaluate((el) => el.style.getPropertyValue("--invitation-primary"))).toBe("#a890cb");
    await palette.getByLabel("Mã màu HEX").fill("#142E57");
    await expect(palette.getByLabel("Chọn màu tùy chỉnh")).toHaveValue("#142e57");
    await palette.getByRole("button", { name: "Vàng champagne" }).click();
    await expect(root).not.toHaveAttribute("data-custom-palette");
    await expect(palette).toContainText("Vàng champagne");
    await expect(palette.getByRole("button", { name: "Vàng champagne" })).toHaveAttribute("aria-pressed", "true");
    await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
    await expect(sidebar.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Lan Chi");
    await nav.getByRole("button", { name: "Trang bìa", exact: true }).click();
    await expect(palette.getByLabel("Chọn màu tùy chỉnh")).toHaveValue("#725220");
    await palette.getByLabel("Chọn màu tùy chỉnh").fill("#a890cb");
    await expect(root).toHaveAttribute("data-custom-palette", "true");
    await palette.getByRole("button", { name: "Khôi phục màu ban đầu" }).click();
    await expect(root).toHaveAttribute("data-theme-variant", "original");
    await expect(root).not.toHaveAttribute("data-custom-palette");
    await expect(palette.getByLabel("Chọn màu tùy chỉnh")).toHaveValue("#85252d");
    await app.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await page.reload();
    await expect(root).toHaveAttribute("data-theme-variant", "original");
    await expect(root).not.toHaveAttribute("data-custom-palette");
  });
}
