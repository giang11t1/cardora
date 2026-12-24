import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { themeVariants } from "../src/lib/template-themes";

const designs = [
  { slug: "hy-su", hero: ".traditional-hero", photo: ".traditional-hero-photo", ornament: ".double-happiness" },
  { slug: "the-eternity", hero: ".eternity-hero", photo: ".eternity-hero .hero-background .photo", ornament: ".eternity-invitation" },
  { slug: "dear-love", hero: ".dear-hero", photo: ".dear-hero > .photo", ornament: ".dear-hero-note" },
  { slug: "love-letter", hero: ".letter-hero", photo: ".letter-photograph", ornament: ".letter-handwriting" },
  { slug: "our-film", hero: ".film-hero", photo: ".film-frame", ornament: ".film-titles" },
  { slug: "just-married", hero: ".journey-hero", photo: ".journey-photo", ornament: ".wedding-road-scene" },
  { slug: "the-vow", hero: ".vow-hero", photo: ".vow-portrait", ornament: ".vow-portrait-ornament" },
] as const;

for (const design of designs) {
  test(`${design.slug} keeps its cover design when changing and saving palettes`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/editor/${design.slug}`);
    const app = page.locator(".editor-app:visible");
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    const root = frame.locator(".invitation-theme");
    await expect(root).toHaveAttribute("data-editor-preview-hydrated", "true");
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    const hero = frame.locator(design.hero);
    const photo = frame.locator(design.photo);
    await expect(photo).toBeVisible();
    await expect(frame.locator(design.ornament)).toBeAttached();
    await expect(hero.locator(".hero-background img")).toHaveCount(design.slug === "the-eternity" ? 1 : 0);
    const structure = async () => hero.evaluate((element, selector) => {
      const image = element.querySelector<HTMLElement>(selector)!;
      const heading = element.querySelector("h1")!;
      const heroStyle = getComputedStyle(element), imageStyle = getComputedStyle(image), headingStyle = getComputedStyle(heading);
      return {
        children: Array.from(element.children, (child) => child.className),
        hero: [heroStyle.display, heroStyle.gridTemplateColumns, heroStyle.maxWidth, heroStyle.padding],
        image: [imageStyle.position, imageStyle.width, imageStyle.height, imageStyle.borderRadius, imageStyle.transform],
        heading: [headingStyle.fontFamily, headingStyle.fontSize, headingStyle.lineHeight],
        src: image.querySelector("img")?.getAttribute("src"),
      };
    }, design.photo);
    const before = await structure();
    const variant = themeVariants(getTemplate(design.slug)!)[1];
    const palette = app.getByRole("region", { name: "Màu chủ đạo của thiệp" });
    await palette.getByRole("button", { name: variant.name, exact: true }).click();
    await expect(root).toHaveAttribute("data-theme-variant", variant.id);
    expect(await structure()).toEqual(before);
    await expect(photo.locator("img")).toHaveCSS("filter", "none");
    await app.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await page.reload();
    await expect(root).toHaveAttribute("data-theme-variant", variant.id);
    expect(await structure()).toEqual(before);
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    const popup = page.waitForEvent("popup");
    await app.getByRole("link", { name: "Xem trước" }).click();
    const preview = await popup;
    await preview.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
    await expect(preview.locator(".invitation-theme")).toHaveAttribute("data-theme-variant", variant.id);
    await expect(preview.locator(design.photo)).toBeVisible();
    await expect(preview.locator(`${design.hero} .hero-background img`)).toHaveCount(design.slug === "the-eternity" ? 1 : 0);
    await palette.getByRole("button", { name: "Khôi phục màu ban đầu" }).click();
    await expect(root).toHaveAttribute("data-theme-variant", "original");
    await expect(palette.getByLabel("Mã màu HEX")).toHaveValue(getTemplate(design.slug)!.theme.accent.toUpperCase());
    expect(await structure()).toEqual(before);
  });
}

test("an explicitly saved legacy default background survives reload until reset", async ({ page }) => {
  await page.goto("/editor/just-married");
  await page.evaluate(() => localStorage.setItem("hy:invitation-images:just-married:v1", JSON.stringify({ "hero-background": "/images/wedding-hero.jpg" })));
  await page.reload();
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(frame.locator(".hero-background img")).toHaveCount(1);
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
  await app.getByRole("region", { name: "Ảnh nền trang bìa" }).getByRole("button", { name: "Khôi phục mặc định" }).click();
  await expect(frame.locator(".hero-background img")).toHaveCount(0);
  await app.getByRole("region", { name: "Ảnh nền trang bìa" }).getByRole("button", { name: "Hoàn tác" }).click();
  await expect(frame.locator(".hero-background img")).toHaveCount(1);
  await app.getByRole("region", { name: "Ảnh nền trang bìa" }).getByRole("button", { name: "Làm lại" }).click();
  await expect(frame.locator(".hero-background img")).toHaveCount(0);
  await page.reload();
  await expect(frame.locator(".hero-background img")).toHaveCount(0);
});
