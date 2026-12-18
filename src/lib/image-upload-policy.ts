export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
export const MAX_STORED_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_EDGE = 2560;
export const IMAGE_WEBP_QUALITY = 0.88;
export const IMAGE_TARGET_BYTES = 1.5 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 120_000_000;
export const IMAGE_ACCEPT = ".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif";
export type ImageFormat = "jpeg" | "png" | "webp" | "heif";
export type ImageUploadStage = "queued" | "processing" | "optimizing" | "persisting" | "uploading" | "complete" | "cancelled" | "error";
export const imageUploadLabels: Record<ImageUploadStage, string> = {
  queued: "Đang chờ xử lý ảnh...",
  processing: "Đang xử lý ảnh...",
  optimizing: "Đang tối ưu hình ảnh...",
  persisting: "Đang lưu ảnh trên thiết bị...",
  uploading: "Đang tải ảnh lên...",
  complete: "Đã tải ảnh thành công",
  cancelled: "Đã hủy tải ảnh.",
  error: "Không thể tải ảnh. Vui lòng thử lại.",
};
export function validateImageFile(file: Pick<File, "size" | "type" | "name">) {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Ảnh vượt quá dung lượng cho phép (50 MB).");
  if (file.size < 1) throw new Error("Không thể tải ảnh. Tệp ảnh trống.");
  const formats: Record<string, string[]> = {
    jpg: ["image/jpeg"], jpeg: ["image/jpeg"], png: ["image/png"], webp: ["image/webp"],
    heic: ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "application/octet-stream"],
    heif: ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "application/octet-stream"],
  };
  const accepted = formats[file.name.split(".").pop()?.toLowerCase() ?? ""];
  if (!accepted || (file.type && !accepted.includes(file.type))) throw new Error("Định dạng ảnh chưa được hỗ trợ.");
}

export function imageOutputSize(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > MAX_IMAGE_PIXELS || Math.max(width, height) > 30_000) {
    throw new Error("Ảnh có kích thước quá lớn (tối đa 120 megapixel và 30.000 pixel mỗi cạnh). Hãy xuất lại ảnh nhỏ hơn.");
  }
  const ratio = Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

export function assertImageNotCancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Đã hủy tải ảnh.", "AbortError");
}
