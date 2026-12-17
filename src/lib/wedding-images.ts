export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_GALLERY_IMAGES = 100;
export function validateImageFile(file: Pick<File, "size" | "type" | "name">) {
  const formats: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
  if (file.size < 1 || file.size > MAX_IMAGE_BYTES) throw new Error("Mỗi ảnh phải có dung lượng từ 1 byte đến 8 MB.");
  if (formats[file.name.split(".").pop()?.toLowerCase() ?? ""] !== file.type) throw new Error("Chỉ nhận ảnh JPEG, PNG hoặc WebP đúng định dạng.");
}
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
    const request = work(transaction.objectStore("images"));
    const close = () => { clearTimeout(timer); db.close(); };
    transaction.oncomplete = () => { close(); resolve(request.result); };
    transaction.onerror = transaction.onabort = () => { close(); reject(new Error("Không đọc hoặc lưu được ảnh. Kiểm tra dung lượng và quyền lưu trữ.")); };
  });
}
export const localImageRepository = {
  async upload(file: File): Promise<string> {
    validateImageFile(file);
    const data = await file.arrayBuffer();
    const bytes = new Uint8Array(data, 0, Math.min(12, data.byteLength));
    const valid = file.type === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 :
      file.type === "image/png" ? bytes.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10" :
        String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (!valid) throw new Error("Nội dung ảnh không khớp định dạng.");
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Không đọc được ảnh. Hãy xuất lại ảnh dưới dạng JPEG."); });
    const pixels = bitmap.width * bitmap.height;
    bitmap.close();
    if (pixels > 40000000 || pixels < 1) throw new Error("Ảnh vượt giới hạn 40 megapixel.");
    const id = `local-image:${crypto.randomUUID()}`;
    await imageOperation("readwrite", (store) => store.add({ data, type: file.type }, id));
    return id;
  },
  async read(id: string): Promise<Blob> {
    const blob: unknown = await imageOperation("readonly", (store) => store.get(id));
    if (blob instanceof Blob) return blob;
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
