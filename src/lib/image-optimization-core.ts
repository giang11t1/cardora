import { inspectImageFile, type ImageInspection } from "./image-file-inspection.ts";
import { assertImageNotCancelled, imageOutputSize, IMAGE_TARGET_BYTES, IMAGE_WEBP_QUALITY, MAX_STORED_IMAGE_BYTES, type ImageUploadStage } from "./image-upload-policy.ts";

export type ImageOptimizationMetadata = {
  version: 1; originalBytes: number; bytes: number; originalWidth: number; originalHeight: number;
  width: number; height: number; mime: string; elapsedMs: number; recompressed: boolean;
};
export type OptimizedImage = { blob: Blob; metadata: ImageOptimizationMetadata };
export type ImageUploadOptions = { signal?: AbortSignal; onStage?: (stage: ImageUploadStage) => void };

export class ImageOptimizationUnavailable extends Error {}

function hasTransparency(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number) {
  const pixels = context.getImageData(0, 0, width, height).data;
  for (let index = 3; index < pixels.length; index += 4) if (pixels[index] !== 255) return true;
  return false;
}

async function decodeBitmap(file: Blob, info: ImageInspection, size: { width: number; height: number }) {
  try {
    return await createImageBitmap(file, info.format === "heif" ? { imageOrientation: "from-image" } : { imageOrientation: "from-image", resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high" });
  } catch (failure) {
    if (info.format !== "heif") throw new Error("Không thể tải ảnh. Tệp ảnh bị hỏng hoặc trình duyệt không đọc được ảnh.", { cause: failure });
    const { heicTo } = await import("heic-to/next");
    try {
      return await heicTo({ blob: file, type: "bitmap" });
    } catch (error) { throw new Error("Không chuyển đổi được ảnh HEIC/HEIF. Hãy xuất ảnh sang JPEG rồi thử lại.", { cause: error }); }
  }
}

export async function optimizeImageInWorker(file: File, onStage: (stage: ImageUploadStage) => void): Promise<OptimizedImage> {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function") throw new ImageOptimizationUnavailable("Trình duyệt không hỗ trợ tối ưu trong worker.");
  const start = performance.now();
  onStage("processing");
  const info = await inspectImageFile(file);
  const oriented = info.orientation >= 5 ? { width: info.height, height: info.width } : info;
  let size = imageOutputSize(oriented.width, oriented.height);
  const bitmap = await decodeBitmap(file, info, size);
  let canvas: OffscreenCanvas | undefined;
  try {
    if (info.format === "heif") size = imageOutputSize(bitmap.width, bitmap.height);
    const keep = info.format !== "heif" && info.orientation === 1 && size.width === info.width && size.height === info.height && info.sanitized.size <= IMAGE_TARGET_BYTES;
    let blob = info.sanitized;
    if (!keep) {
      onStage("optimizing");
      canvas = new OffscreenCanvas(size.width, size.height);
      const context = canvas.getContext("2d");
      if (!context) throw new ImageOptimizationUnavailable("Không tạo được vùng tối ưu ảnh.");
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      blob = await canvas.convertToBlob({ type: "image/webp", quality: IMAGE_WEBP_QUALITY });
      if (blob.type === "image/png" && !hasTransparency(context, size.width, size.height)) blob = await canvas.convertToBlob({ type: "image/jpeg", quality: IMAGE_WEBP_QUALITY });
      if (!["image/webp", "image/png", "image/jpeg"].includes(blob.type)) throw new Error("Không xuất được ảnh WebP, JPEG hoặc PNG.");
    }
    if (blob.size > MAX_STORED_IMAGE_BYTES) throw new Error("Ảnh tối ưu vẫn vượt 15 MB. Hãy xuất ảnh nhỏ hơn rồi thử lại.");
    return { blob, metadata: { version: 1, originalBytes: file.size, bytes: blob.size, originalWidth: info.format === "heif" ? bitmap.width : oriented.width, originalHeight: info.format === "heif" ? bitmap.height : oriented.height, ...size, mime: blob.type, elapsedMs: performance.now() - start, recompressed: !keep } };
  } finally {
    bitmap.close();
    if (canvas) { canvas.width = 1; canvas.height = 1; }
  }
}

export async function optimizeOnMainThread(file: File, options: ImageUploadOptions): Promise<OptimizedImage> {
  const start = performance.now();
  options.onStage?.("processing");
  const info = await inspectImageFile(file);
  assertImageNotCancelled(options.signal);
  // Browsers without workers cannot safely allocate professional-size full RGBA buffers.
  if (info.width * info.height > 40_000_000) throw new Error("Trình duyệt này không đủ khả năng xử lý ảnh lớn. Hãy mở bằng Safari hoặc Chrome mới nhất.");
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement("canvas");
  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => { options.signal?.removeEventListener("abort", abort); image.onload = null; image.onerror = null; };
      const abort = () => { cleanup(); image.src = ""; reject(new DOMException("Đã hủy tải ảnh.", "AbortError")); };
      image.onload = () => { cleanup(); resolve(); };
      image.onerror = () => { cleanup(); reject(new Error(info.format === "heif" ? "Trình duyệt không hỗ trợ HEIC/HEIF. Hãy mở bằng Safari hoặc Chrome mới nhất, hoặc xuất ảnh sang JPEG." : "Không thể tải ảnh. Tệp ảnh bị hỏng.")); };
      options.signal?.addEventListener("abort", abort, { once: true });
      image.src = url;
    });
    assertImageNotCancelled(options.signal);
    const size = imageOutputSize(image.naturalWidth, image.naturalHeight);
    const keep = info.format !== "heif" && info.orientation === 1 && size.width === info.width && size.height === info.height && info.sanitized.size <= IMAGE_TARGET_BYTES;
    let blob = info.sanitized;
    if (!keep) {
      options.onStage?.("optimizing");
      await new Promise((resolve) => setTimeout(resolve, 0));
      assertImageNotCancelled(options.signal);
      canvas.width = size.width; canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Không thể tối ưu ảnh trong trình duyệt này.");
      context.drawImage(image, 0, 0, size.width, size.height);
      const encode = (type: string) => new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Không xuất được ảnh tối ưu.")), type, IMAGE_WEBP_QUALITY));
      blob = await encode("image/webp");
      if (blob.type === "image/png" && !hasTransparency(context, size.width, size.height)) blob = await encode("image/jpeg");
    }
    assertImageNotCancelled(options.signal);
    if (blob.size > MAX_STORED_IMAGE_BYTES) throw new Error("Ảnh tối ưu vẫn vượt 15 MB. Hãy xuất ảnh nhỏ hơn rồi thử lại.");
    return { blob, metadata: { version: 1, originalBytes: file.size, bytes: blob.size, originalWidth: image.naturalWidth, originalHeight: image.naturalHeight, ...size, mime: blob.type, elapsedMs: performance.now() - start, recompressed: !keep } };
  } finally { image.src = ""; URL.revokeObjectURL(url); canvas.width = 1; canvas.height = 1; }
}
