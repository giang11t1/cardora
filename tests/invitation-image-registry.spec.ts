import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { defaultPresentation, resolveWeddingDocument } from "../src/lib/wedding-document";
import { invitationImages } from "../src/lib/invitation-images";
import { projectPublicImages, projectPublicPresentation } from "../src/lib/publication-allowlist";
import { createArtwork } from "../src/lib/atelier";

const frame = 'iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible';

for (const template of templates) {
  test(`${template.slug}: every rendered editable image has a registered and publishable slot`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/editor/${template.slug}`);
    const preview = page.frameLocator(frame);
    await expect(preview.locator(".invitation-theme")).toHaveAttribute("data-editor-preview-hydrated", "true");
    const ids = await preview.locator("[data-invitation-image-id], [data-gallery-image-id]").evaluateAll((nodes) =>
      [...new Set(nodes.map((node) => node.getAttribute("data-gallery-image-id")
        ? `gallery:${node.getAttribute("data-gallery-image-id")}` : node.getAttribute("data-invitation-image-id")!))]);
    const wedding = weddingForTemplate(template);
    const document = resolveWeddingDocument(wedding, defaultPresentation(template.slug), template.slug);
    const registered = new Set(invitationImages(wedding, document, {}, null, template.slug).map((image) => image.id));
    expect(ids.filter((id) => !registered.has(id))).toEqual([]);
    const overrides = Object.fromEntries(ids.map((id) => [id, "/images/couple.jpg"]));
    expect(Object.keys(projectPublicImages(overrides)).sort()).toEqual([...ids].sort());
    const transforms = Object.fromEntries(ids.map((id) => [id, { scale: 1.5, fit: "cover", positionX: 0, positionY: 0 }]));
    expect(Object.keys(projectPublicPresentation({ imageTransforms: transforms }).imageTransforms as object).sort()).toEqual([...ids].sort());
  });
}

for (const slug of ["the-eternity", "the-vow", "moonlit-garden"]) {
  test(`${slug}: a custom cover keeps the closing background separately editable`, async ({ page }) => {
    const artwork = createArtwork();
    await page.addInitScript(({ slug, artwork }) => {
      localStorage.setItem(`hy:artwork:${slug}:v1`, JSON.stringify(artwork));
    }, { slug, artwork });
    await page.goto(`/editor/${slug}`);
    const preview = page.frameLocator(frame);
    await expect(preview.locator(".saved-artwork-hero [data-invitation-image-id=cover]")).toHaveCount(1);
    await expect(preview.locator(".wedding-closing [data-invitation-image-id=closing-background]")).toHaveCount(1);
    await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    await expect(page.getByRole("button", { name: "Xem ảnh Ảnh trang bìa", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Xem ảnh Ảnh nền", exact: true })).toBeVisible();
  });
}
