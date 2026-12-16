import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { themeVariants } from "../src/lib/template-themes";

test("The Eternity applies and restores the visible cover gradient and shows its actual image", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/the-eternity");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const root = frame.locator(".invitation-theme");
  await expect(root).toHaveAttribute("data-editor-preview-hydrated", "true");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
  const palette = app.getByRole("region", { name: "Màu chủ đạo của thiệp" });
  const settings = app.getByRole("region", { name: "Ảnh nền trang bìa" });
  const image = frame.locator('.eternity-hero [data-invitation-image-id="hero"] img');
  const thumbnail = settings.getByRole("img", { name: "Ảnh nền trang bìa" });
  const source = (element: HTMLImageElement) => {
    const url = new URL(element.src);
    return url.searchParams.get("url") ?? url.pathname;
  };
  await expect.poll(() => thumbnail.evaluate(source)).toBe(await image.evaluate(source));
  const overlay = frame.locator(".eternity-overlay");
  const gradient = () => overlay.evaluate((element) => getComputedStyle(element).backgroundImage);
  const original = await gradient();
  const variant = themeVariants(getTemplate("the-eternity")!)[1];
  await palette.getByRole("button", { name: variant.name, exact: true }).click();
  await expect(root).toHaveAttribute("data-theme-variant", variant.id);
  await expect.poll(gradient).not.toBe(original);
  const preset = await gradient();
  await palette.getByRole("button", { name: themeVariants(getTemplate("the-eternity")!)[2].name, exact: true }).click();
  await expect.poll(gradient).not.toBe(preset);
  let previous = await gradient();
  for (const color of ["#142e57", "#f7b8cc"]) {
    await palette.getByLabel("Mã màu HEX").fill(color);
    await expect.poll(gradient).not.toBe(previous);
    previous = await gradient();
    await expect(frame.locator(".eternity-invitation h1")).toHaveCSS("color", "rgb(255, 250, 240)");
    await expect(frame.locator(".eternity-invitation")).not.toHaveCSS("text-shadow", "none");
  }
  const custom = await gradient();
  await expect(image).toHaveCSS("filter", "none");
  await app.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await page.reload();
  await expect.poll(gradient).toBe(custom);
  const popup = page.waitForEvent("popup");
  await app.getByRole("link", { name: "Xem trước" }).click();
  const preview = await popup;
  await preview.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(preview.locator(".eternity-overlay")).toHaveCSS("background-image", custom);
  await preview.close();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
  await palette.getByRole("button", { name: "Khôi phục màu ban đầu" }).click();
  await expect.poll(gradient).toBe(original);
  await page.evaluate(() => localStorage.setItem("hy:invitation-images:the-eternity:v1", JSON.stringify({ "hero-background": "/images/flowers.jpg" })));
  await page.reload();
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
  await expect.poll(() => thumbnail.evaluate(source)).toBe("/images/flowers.jpg");
  await expect.poll(() => frame.locator(".hero-background img").evaluate(source)).toBe("/images/flowers.jpg");
  await settings.getByRole("button", { name: "Khôi phục mặc định" }).click();
  await expect.poll(() => thumbnail.evaluate(source)).toBe(await image.evaluate(source));
});

for (const slug of ["hy-su", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"] as const) {
  test(`${slug} colors an explicitly configured background without changing the image`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/editor/${slug}`);
    await page.evaluate((id) => localStorage.setItem(`hy:invitation-images:${id}:v1`, JSON.stringify({ "hero-background": "/images/flowers.jpg" })), slug);
    await page.reload();
    const app = page.locator(".editor-app:visible");
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await expect(frame.locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    const palette = app.getByRole("region", { name: "Màu chủ đạo của thiệp" });
    const background = frame.locator(".hero-background");
    const tint = () => background.locator(".hero-background-overlay").evaluate((el) => getComputedStyle(el).backgroundColor);
    await palette.getByRole("button", { name: themeVariants(getTemplate(slug)!)[1].name, exact: true }).click();
    const presetColor = themeVariants(getTemplate(slug)!)[1].tokens.primary;
    const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
    await expect.poll(tint).toBe(rgb(presetColor));
    const preset = await tint();
    await palette.getByLabel("Mã màu HEX").fill("#142e57");
    await expect.poll(tint).toBe("rgb(20, 46, 87)");
    expect(await tint()).not.toBe(preset);
    await expect(background.locator("img")).toHaveCSS("filter", "none");
    await palette.getByRole("button", { name: "Khôi phục màu ban đầu" }).click();
    await expect.poll(tint).toBe(rgb(themeVariants(getTemplate(slug)!)[0].tokens.primary));
  });
}
