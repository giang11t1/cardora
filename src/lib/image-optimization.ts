import { ImageOptimizationUnavailable, optimizeOnMainThread, type ImageUploadOptions, type OptimizedImage } from "./image-optimization-core.ts";
import { assertImageNotCancelled, validateImageFile, type ImageUploadStage } from "./image-upload-policy.ts";
export type { ImageUploadOptions, OptimizedImage, ImageOptimizationMetadata } from "./image-optimization-core.ts";

function runWorker(file: File, options: ImageUploadOptions): Promise<OptimizedImage> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try { worker = new Worker(new URL("./image-optimization.worker.ts", import.meta.url), { type: "module" }); }
    catch (failure) { reject(new ImageOptimizationUnavailable("Không mở được worker.", { cause: failure })); return; }
    const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener("abort", abort); worker.terminate(); };
    const abort = () => { cleanup(); reject(new DOMException("Đã hủy tải ảnh.", "AbortError")); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Xử lý ảnh quá lâu. Hãy thử lại với ảnh nhỏ hơn.")); }, 120_000);
    options.signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = (event: MessageEvent<{ stage?: ImageUploadStage; result?: OptimizedImage; error?: string; unavailable?: boolean }>) => {
      if (event.data.stage) options.onStage?.(event.data.stage);
      else {
        cleanup();
        if (event.data.result) resolve(event.data.result);
        else reject(event.data.unavailable ? new ImageOptimizationUnavailable(event.data.error) : new Error(event.data.error ?? "Không thể tối ưu ảnh."));
      }
    };
    worker.onerror = (event) => { event.preventDefault(); cleanup(); reject(new ImageOptimizationUnavailable("Không tải được worker tối ưu ảnh.")); };
    worker.postMessage(file);
  });
}

let queue: Promise<unknown> = Promise.resolve();
export function withImageProcessingQueue<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const result = queue.then(() => { assertImageNotCancelled(signal); return work(); });
  queue = result.then(() => undefined, () => undefined);
  return result;
}

export function optimizeImage(file: File, options: ImageUploadOptions = {}): Promise<OptimizedImage> {
  validateImageFile(file);
  options.onStage?.("queued");
  return withImageProcessingQueue(async () => {
    assertImageNotCancelled(options.signal);
    if (typeof Worker === "function") {
      try { return await runWorker(file, options); }
      catch (failure) {
        if (!(failure instanceof ImageOptimizationUnavailable)) throw failure;
        console.warn("[image optimization] Worker unavailable; using bounded native canvas fallback.");
      }
    }
    return optimizeOnMainThread(file, options);
  }, options.signal);
}
