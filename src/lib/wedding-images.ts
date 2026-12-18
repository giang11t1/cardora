import { optimizeImage, type ImageUploadOptions } from "./image-optimization.ts";
import { assertImageNotCancelled } from "./image-upload-policy.ts";
export { MAX_IMAGE_BYTES, validateImageFile, IMAGE_ACCEPT } from "./image-upload-policy.ts";
export const MAX_GALLERY_IMAGES = 100;
async function imageDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("Trình duyệt không hỗ trợ kho ảnh IndexedDB.")); return; }
    const request = indexedDB.open("hy-wedding-images", 1);
    let done = false;
    const fail = (message: string) => { if (!done) { done = true; clearTimeout(timer); reject(new Error(message)); } };
    const timer = setTimeout(() => fail("Mở kho ảnh quá lâu. Hãy đóng tab cũ rồi thử lại."), 15000);
    request.onupgradeneeded = () => request.result.createObjectStore("images");
    request.onerror = () => fail("Không mở được kho ảnh. Kiểm tra quyền lưu trữ.");
    request.onblocked = () => fail("Kho ảnh bị khóa bởi tab cũ. Hãy đóng tab đó.");
    request.onsuccess = () => { if (done) { request.result.close(); return; } done = true; clearTimeout(timer); resolve(request.result); };
  });
}
async function imageOperation<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await imageDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction("images", mode);
    const timer = setTimeout(() => transaction.abort(), 15000);
    const close = () => { clearTimeout(timer); db.close(); };
    transaction.onerror = transaction.onabort = () => { close(); reject(new Error("Không đọc hoặc lưu được ảnh. Kiểm tra dung lượng và quyền lưu trữ.", { cause: transaction.error })); };
    try {
      const request = work(transaction.objectStore("images"));
      transaction.oncomplete = () => { close(); resolve(request.result); };
    } catch (error) {
      transaction.abort();
      close();
      reject(new Error("Không đọc hoặc lưu được ảnh. Kiểm tra dung lượng và quyền lưu trữ.", { cause: error }));
    }
  });
}
export const localImageRepository = {
  async upload(file: File, options: ImageUploadOptions = {}): Promise<string> {
    const { blob, metadata } = await optimizeImage(file, options);
    assertImageNotCancelled(options.signal);
    options.onStage?.("persisting");
    // Safari cannot reliably persist worker-created Blobs; only copy the bounded optimized bytes.
    const data = await blob.arrayBuffer();
    assertImageNotCancelled(options.signal);
    const id = `local-image:${crypto.randomUUID()}`;
    await imageOperation("readwrite", (store) => store.add({ data, type: blob.type, metadata }, id));
    if (options.signal?.aborted) {
      await imageOperation("readwrite", (store) => store.delete(id));
      assertImageNotCancelled(options.signal);
    }
    return id;
  },
  async read(id: string): Promise<Blob> {
    const blob: unknown = await imageOperation("readonly", (store) => store.get(id));
    if (blob instanceof Blob) return blob;
    if (blob && typeof blob === "object" && "blob" in blob && blob.blob instanceof Blob) return blob.blob;
    if (blob && typeof blob === "object" && "data" in blob && blob.data instanceof ArrayBuffer && "type" in blob && typeof blob.type === "string") {
      return new Blob([blob.data], { type: blob.type });
    }
    throw new Error("Ảnh không còn trên thiết bị này. Hãy tải lại ảnh trong trình chỉnh sửa.");
  },
  async list(): Promise<string[]> {
    const keys = await imageOperation("readonly", (store) => store.getAllKeys());
    return keys.filter((key): key is string => typeof key === "string" && /^local-image:[0-9a-f-]{36}$/.test(key));
  },
  async remove(id: string) { await imageOperation("readwrite", (store) => store.delete(id)); },
};
