import { expect, test, type Page, type Locator, type TestInfo } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname } from "node:path";
import { pngFixture, orientedJpeg } from "./image-upload-fixtures";

const generatedFiles = new Map<string, string[]>();
test.afterEach(async ({ page }, info) => {
  await page.close();
  for (const path of generatedFiles.get(info.testId) ?? []) unlinkSync(path);
  generatedFiles.delete(info.testId);
});
async function openGallery(page: Page) {
  await page.setViewportSize({ width: 1450, height: 900 });
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh" }).click();
  return page.locator(".gallery-settings");
}
async function setFiles(input: Locator, files: Array<{ name: string; mimeType: string; buffer: Buffer }>, info: TestInfo) {
  // Playwright's in-memory transport caps payloads at 50 decimal MB, below the editor's 50 MiB.
  const paths = files.map((file) => info.outputPath(file.name));
  for (let index = 0; index < paths.length; index++) { mkdirSync(dirname(paths[index]), { recursive: true }); writeFileSync(paths[index], files[index].buffer); }
  generatedFiles.set(info.testId, [...(generatedFiles.get(info.testId) ?? []), ...paths]);
  await input.setInputFiles(paths);
}
async function metadata(page: Page) {
  return page.evaluate(() => new Promise<Array<{ metadata: { originalBytes: number; bytes: number; width: number; height: number; elapsedMs: number; mime: string; recompressed: boolean }; type: string }>>((resolve, reject) => {
    const request = indexedDB.open("hy-wedding-images", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("images");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const records = db.transaction("images").objectStore("images").getAll();
      records.onsuccess = () => { resolve(records.result.map((record) => ({ metadata: record.metadata, type: record.type ?? record.blob.type }))); db.close(); };
      records.onerror = () => { reject(records.error); db.close(); };
    };
  }));
}

for (const mb of [5, 10, 20, 30, 50]) test(`${mb} MiB JPEG source optimizes before persistence and survives reload`, async ({ page, browserName }, info) => {
  const gallery = await openGallery(page);
  const photo = readFileSync("public/images/couple.jpg");
  const buffer = Buffer.alloc(mb * 1024 ** 2); photo.copy(buffer);
  await setFiles(gallery.getByLabel("Thêm nhiều ảnh"), [{ name: `wedding-${mb}.jpg`, mimeType: "image/jpeg", buffer }], info);
  await expect(gallery.getByText("Đã tải ảnh thành công")).toBeVisible({ timeout: 60000 });
  const completed = gallery.locator('[data-upload-stage="complete"]');
  await expect(completed.locator(".image-upload-name")).toHaveText(`wedding-${mb}.jpg`);
  await expect(completed.locator("small")).toHaveCount(0);
  const [result] = await metadata(page);
  expect(result.metadata.originalBytes).toBe(buffer.length);
  expect(result.metadata.width).toBe(1200); expect(result.metadata.height).toBe(801);
  expect(result.metadata.bytes).toBeLessThan(1.5 * 1024 ** 2);
  if (browserName === "chromium") expect(result.type).toBe("image/webp");
  else expect(["image/webp", "image/jpeg"]).toContain(result.type);
  console.log("IMAGE_MEASUREMENT", JSON.stringify({ fixture: `byte-boundary-${mb}MiB`, ...result.metadata }));
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:hy-su:v1")!).galleryImages.some((image: { src: string }) => image.src.startsWith("local-image:")))).toBe(true);
});

test("12 MP high-entropy PNG downsizes without distortion; transparent and oriented images commit independently", async ({ page }, info) => {
  test.setTimeout(120000);
  const gallery = await openGallery(page);
  const highResolution = pngFixture(4000, 3000);
  await page.evaluate(() => {
    let previous = performance.now();
    document.documentElement.dataset.imageUploadMaxLag = "0";
    const timer = setInterval(() => {
      const now = performance.now();
      document.documentElement.dataset.imageUploadMaxLag = String(Math.max(Number(document.documentElement.dataset.imageUploadMaxLag), now - previous));
      previous = now;
    }, 16);
    document.addEventListener("image-upload-test-stop", () => clearInterval(timer), { once: true });
  });
  await setFiles(gallery.getByLabel("Thêm nhiều ảnh"), [
    { name: "high-resolution.png", mimeType: "image/png", buffer: highResolution },
    { name: "transparent.png", mimeType: "image/png", buffer: pngFixture(80, 120, true) },
    { name: "orientation.jpg", mimeType: "image/jpeg", buffer: orientedJpeg(readFileSync("public/images/couple.jpg")) },
    { name: "oriented.png", mimeType: "image/png", buffer: pngFixture(80, 120, true, true) },
  ], info);
  await expect(gallery.getByText("Đã tải ảnh thành công")).toHaveCount(4, { timeout: 90000 });
  const records = await metadata(page);
  expect(records).toHaveLength(4);
  const maxLag = await page.evaluate(() => { document.dispatchEvent(new Event("image-upload-test-stop")); return Number(document.documentElement.dataset.imageUploadMaxLag); });
  expect(maxLag).toBeLessThan(500);
  const large = records.find((record) => record.metadata.originalBytes === highResolution.length)!;
  expect(large.metadata.width).toBe(2560); expect(large.metadata.height).toBe(1920);
  expect(large.metadata.bytes).toBeLessThan(15 * 1024 ** 2);
  const portrait = records.find((record) => record.metadata.width === 801)!;
  expect(portrait.metadata.height).toBe(1200);
  expect(records.find((record) => record.metadata.width === 120)!.metadata.height).toBe(80);
  const transparent = records.find((record) => record.metadata.width === 80)!;
  expect(transparent.metadata.recompressed).toBe(false);
  const alpha = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open("hy-wedding-images", 1);
    request.onsuccess = () => {
      const db = request.result; const records = db.transaction("images").objectStore("images").getAll();
      records.onsuccess = async () => {
        try {
          const record = records.result.find((item) => item.metadata.width === 80);
          const blob = record.blob ?? new Blob([record.data], { type: record.type });
          const image = await createImageBitmap(blob); const canvas = document.createElement("canvas"); canvas.width = 80; canvas.height = 120;
          const context = canvas.getContext("2d")!; context.drawImage(image, 0, 0); resolve(context.getImageData(0, 0, 1, 1).data[3]); image.close(); canvas.width = 1; canvas.height = 1;
        } catch (error) { reject(error); } finally { db.close(); }
      };
    };
  }));
  expect(alpha).toBe(0);
  console.log("IMAGE_MEASUREMENT", JSON.stringify({ fixture: "procedural-high-entropy-12MP", maxUiIntervalMs: maxLag, ...large.metadata }));
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:hy-su:v1")!).galleryImages.filter((image: { src: string }) => image.src.startsWith("local-image:")).length)).toBe(4);
});

for (const extension of ["heic", "heif"]) test(`${extension.toUpperCase()} primary image converts to a persistent non-destructive asset`, async ({ page, browserName }) => {
  const gallery = await openGallery(page);
  const warnings: string[] = [];
  page.on("console", (message) => { if (message.text().includes("[image optimization]")) warnings.push(message.text()); });
  await gallery.getByLabel("Thêm nhiều ảnh").setInputFiles({ name: `portrait.${extension}`, mimeType: `image/${extension}`, buffer: readFileSync("tests/fixtures/image-upload/portrait.heic") });
  await expect(gallery.getByText("Đã tải ảnh thành công")).toBeVisible({ timeout: 90000 });
  const [result] = await metadata(page);
  if (browserName === "chromium") expect(result.type).toBe("image/webp");
  else expect(["image/webp", "image/jpeg"]).toContain(result.type);
  expect(result.metadata.width).toBe(1000); expect(result.metadata.height).toBe(1500);
  expect(warnings).toEqual([]);
  console.log("IMAGE_MEASUREMENT", JSON.stringify({ fixture: "HEIC-from-existing-portrait", ...result.metadata }));
});

test("worker-unavailable native fallback preserves small photo quality and portrait orientation", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, "Worker", { value: undefined }); });
  const gallery = await openGallery(page);
  await gallery.getByLabel("Thêm nhiều ảnh").setInputFiles([
    { name: "portrait.jpg", mimeType: "image/jpeg", buffer: readFileSync("public/images/flowers.jpg") },
    { name: "oriented.jpg", mimeType: "image/jpeg", buffer: orientedJpeg(readFileSync("public/images/couple.jpg")) },
  ]);
  await expect(gallery.getByText("Đã tải ảnh thành công")).toHaveCount(2);
  const records = await metadata(page);
  expect(records.find((record) => record.metadata.width === 1000)!.metadata.recompressed).toBe(false);
  expect(records.find((record) => record.metadata.width === 801)!.metadata.height).toBe(1200);
  console.log("IMAGE_MEASUREMENT", JSON.stringify({ fixture: "original-wedding-portrait", ...records.find((record) => record.metadata.width === 1000)!.metadata }));
});

test("active HEIC conversion can be cancelled and retried without orphaned local assets", async ({ page }) => {
  const gallery = await openGallery(page);
  await gallery.getByLabel("Thêm nhiều ảnh").setInputFiles("tests/fixtures/image-upload/portrait.heic");
  await gallery.getByRole("button", { name: "Hủy tải portrait.heic" }).click();
  await expect(gallery.getByText("Đã hủy tải ảnh.")).toBeVisible();
  expect(await metadata(page)).toHaveLength(0);
  await gallery.getByRole("button", { name: "Thử lại portrait.heic" }).click();
  await expect(gallery.getByText("Đã tải ảnh thành công")).toBeVisible({ timeout: 60000 });
  expect(await metadata(page)).toHaveLength(1);
});

test("failed draft commits remove the new Blob and never report success", async ({ page }) => {
  const gallery = await openGallery(page);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "hy:presentation:hy-su:v1") throw new DOMException("Quota exceeded", "QuotaExceededError");
      original.call(this, key, value);
    };
  });
  await gallery.getByLabel("Thêm nhiều ảnh").setInputFiles("public/images/couple.jpg");
  await expect(gallery.getByText("Không lưu được ảnh vào bản nháp.", { exact: false })).toBeVisible();
  await expect(gallery.getByText("Đã tải ảnh thành công")).toHaveCount(0);
  expect(await metadata(page)).toHaveLength(0);
});

test("oversize and corrupt files fail without assets; retry and queued cancellation are explicit", async ({ page }, info) => {
  const gallery = await openGallery(page);
  await setFiles(gallery.getByLabel("Thêm nhiều ảnh"), [
    { name: "too-large.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(50 * 1024 ** 2 + 1) },
    { name: "corrupt.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image") },
  ], info);
  await expect(gallery.getByText("Ảnh vượt quá dung lượng cho phép (50 MB).")).toBeVisible();
  await expect(gallery.getByText(/Nội dung ảnh không khớp/)).toBeVisible();
  await gallery.getByRole("button", { name: "Thử lại corrupt.jpg" }).click();
  await expect(gallery.locator('[data-upload-stage="error"]')).toHaveCount(2);
  await gallery.getByRole("button", { name: "Đóng", exact: true }).click();
  await gallery.getByLabel("Thêm nhiều ảnh").setInputFiles([
    { name: "first.png", mimeType: "image/png", buffer: pngFixture(3000, 2000) },
    { name: "second.jpg", mimeType: "image/jpeg", buffer: readFileSync("public/images/couple.jpg") },
  ]);
  await gallery.getByRole("button", { name: "Hủy tải second.jpg" }).click();
  await expect(gallery.getByText("Đã hủy tải ảnh.")).toBeVisible();
  await expect(gallery.getByText("Đã tải ảnh thành công")).toBeVisible({ timeout: 60000 });
  await gallery.getByRole("button", { name: "Thử lại second.jpg" }).click();
  await expect(gallery.getByText("Đã tải ảnh thành công")).toHaveCount(2);
  expect(await metadata(page)).toHaveLength(2);
});
