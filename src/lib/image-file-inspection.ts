import { imageOutputSize, type ImageFormat } from "./image-upload-policy.ts";

export type ImageInspection = { format: ImageFormat; width: number; height: number; orientation: number; sanitized: Blob };
const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);
const read = async (blob: Blob, start: number, length: number) => new Uint8Array(await blob.slice(start, start + length).arrayBuffer());
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const invalid = () => new Error("Nội dung ảnh không khớp định dạng. Tệp ảnh có thể bị hỏng.");

export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (bytes.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10") return "png";
  if (text(bytes.slice(0, 4)) === "RIFF" && text(bytes.slice(8, 12)) === "WEBP") return "webp";
  if (text(bytes.slice(4, 8)) === "ftyp" && /(?:heic|heix|hevc|hevx|mif1|msf1)/.test(text(bytes.slice(8)))) return "heif";
  return null;
}

function exifOrientation(bytes: Uint8Array) {
  const base = text(bytes.slice(0, 6)) === "Exif\u0000\u0000" ? 6 : 0;
  if (bytes.length < base + 8 || !["II", "MM"].includes(text(bytes.slice(base, base + 2)))) return 1;
  const data = view(bytes);
  const little = text(bytes.slice(base, base + 2)) === "II";
  if (data.getUint16(base + 2, little) !== 42) return 1;
  const offset = base + data.getUint32(base + 4, little);
  if (offset + 2 > bytes.length) return 1;
  const count = data.getUint16(offset, little);
  for (let index = 0; index < count; index++) {
    const position = offset + 2 + index * 12;
    if (position + 12 > bytes.length) break;
    if (data.getUint16(position, little) === 0x112) {
      const orientation = data.getUint16(position + 8, little);
      return orientation >= 1 && orientation <= 8 ? orientation : 1;
    }
  }
  return 1;
}

async function inspectJpeg(blob: Blob): Promise<ImageInspection> {
  let position = 2;
  let width = 0; let height = 0; let orientation = 1;
  const parts: BlobPart[] = [blob.slice(0, 2)];
  for (let index = 0; index < 4096 && position < blob.size; index++) {
    const header = await read(blob, position, 4);
    if (header.length < 4 || header[0] !== 255) throw invalid();
    if (header[1] === 255) { parts.push(blob.slice(position, position + 1)); position++; continue; }
    const marker = header[1];
    if (marker === 0xda) { parts.push(blob.slice(position)); break; }
    const length = view(header).getUint16(2);
    if (length < 2 || position + 2 + length > blob.size) throw invalid();
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      const dimensions = await read(blob, position + 4, 5);
      if (dimensions.length !== 5) throw invalid();
      height = view(dimensions).getUint16(1); width = view(dimensions).getUint16(3);
    }
    if (marker === 0xe1) {
      const metadata = await read(blob, position + 4, length - 2);
      if (text(metadata.slice(0, 6)) === "Exif\u0000\u0000") orientation = exifOrientation(metadata);
    }
    if (!(marker >= 0xe3 && marker <= 0xed) && ![0xe1, 0xfe].includes(marker)) parts.push(blob.slice(position, position + length + 2));
    position += length + 2;
  }
  imageOutputSize(width, height);
  return { format: "jpeg", width, height, orientation, sanitized: new Blob(parts, { type: "image/jpeg" }) };
}

async function inspectPng(blob: Blob): Promise<ImageInspection> {
  let position = 8; let width = 0; let height = 0; let end = false; let orientation = 1;
  const parts: BlobPart[] = [blob.slice(0, 8)];
  for (let index = 0; index < 4096 && position + 12 <= blob.size; index++) {
    const header = await read(blob, position, 8);
    const length = view(header).getUint32(0);
    const type = text(header.slice(4));
    if (position + length + 12 > blob.size) throw invalid();
    if (type === "IHDR") {
      if (length !== 13) throw invalid();
      const dimensions = await read(blob, position + 8, 8);
      width = view(dimensions).getUint32(0); height = view(dimensions).getUint32(4);
    }
    if (type === "eXIf") orientation = exifOrientation(await read(blob, position + 8, length));
    if (type === "acTL") throw new Error("Ảnh động chưa được hỗ trợ. Hãy chọn một ảnh tĩnh.");
    if (["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "sRGB", "gAMA", "cHRM", "iCCP"].includes(type)) parts.push(blob.slice(position, position + length + 12));
    position += length + 12;
    if (type === "IEND") { end = true; break; }
  }
  if (!end) throw invalid();
  imageOutputSize(width, height);
  return { format: "png", width, height, orientation, sanitized: new Blob(parts, { type: "image/png" }) };
}

async function inspectWebp(blob: Blob): Promise<ImageInspection> {
  const header = await read(blob, 0, 12);
  const end = view(header).getUint32(4, true) + 8;
  if (end > blob.size) throw invalid();
  let position = 12; let width = 0; let height = 0; let orientation = 1;
  const parts: BlobPart[] = [];
  for (let index = 0; index < 4096 && position + 8 <= end; index++) {
    const chunk = await read(blob, position, 8);
    const type = text(chunk.slice(0, 4));
    const length = view(chunk).getUint32(4, true);
    const next = position + 8 + length + (length % 2);
    if (next > end) throw invalid();
    const data = await read(blob, position + 8, Math.min(length, 12));
    if (type === "VP8X") {
      if (length !== 10) throw invalid();
      if (data[0] & 2) throw new Error("Ảnh động chưa được hỗ trợ. Hãy chọn một ảnh tĩnh.");
      width = 1 + data[4] + (data[5] << 8) + (data[6] << 16);
      height = 1 + data[7] + (data[8] << 8) + (data[9] << 16);
      data[0] &= ~12;
      parts.push(chunk, data);
    } else {
      if (type === "EXIF") orientation = exifOrientation(await read(blob, position + 8, length));
      if (type === "VP8 " && !width) {
        if (data.length < 10 || text(data.slice(3, 6)) !== "\u009d\u0001\u002a") throw invalid();
        width = view(data).getUint16(6, true) & 0x3fff; height = view(data).getUint16(8, true) & 0x3fff;
      }
      if (type === "VP8L" && !width) {
        if (data.length < 5 || data[0] !== 0x2f) throw invalid();
        const bits = view(data).getUint32(1, true);
        width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1;
      }
      if (!["EXIF", "XMP "].includes(type)) parts.push(blob.slice(position, next));
    }
    position = next;
  }
  imageOutputSize(width, height);
  const body = new Blob(parts);
  const riff = header.slice();
  view(riff).setUint32(4, body.size + 4, true);
  return { format: "webp", width, height, orientation, sanitized: new Blob([riff, body], { type: "image/webp" }) };
}

async function inspectHeif(blob: Blob): Promise<ImageInspection> {
  let width = 0; let height = 0; let boxes = 0;
  // Traverse actual metadata boxes, never scan compressed mdat bytes for lookalike markers.
  const inspectBoxes = async (start: number, end: number, depth: number): Promise<void> => {
    if (depth > 8) throw invalid();
    let position = start;
    while (position + 8 <= end) {
      if (++boxes > 4096) throw invalid();
      const header = await read(blob, position, Math.min(16, end - position));
      const data = view(header);
      let size = data.getUint32(0); let headerSize = 8;
      if (size === 1) {
        if (header.length < 16) throw invalid();
        size = Number(data.getBigUint64(8)); headerSize = 16;
      } else if (size === 0) size = end - position;
      if (!Number.isSafeInteger(size) || size < headerSize || position + size > end) throw invalid();
      const type = text(header.slice(4, 8));
      if (type === "ispe") {
        if (size < headerSize + 12) throw invalid();
        const dimensions = view(await read(blob, position + headerSize + 4, 8));
        const w = dimensions.getUint32(0); const h = dimensions.getUint32(4);
        if (w * h > width * height) { width = w; height = h; }
      } else if (["meta", "iprp", "ipco"].includes(type)) {
        await inspectBoxes(position + headerSize + (type === "meta" ? 4 : 0), position + size, depth + 1);
      }
      position += size;
    }
  };
  await inspectBoxes(0, blob.size, 0);
  if (!width || !height) throw new Error("Không đọc được kích thước HEIC/HEIF. Hãy xuất ảnh sang JPEG rồi thử lại.");
  imageOutputSize(width, height);
  return { format: "heif", width, height, orientation: 1, sanitized: blob };
}

export async function inspectImageFile(file: Blob): Promise<ImageInspection> {
  const format = detectImageFormat(await read(file, 0, 128));
  if (!format) throw invalid();
  const inspection = await ({ jpeg: inspectJpeg, png: inspectPng, webp: inspectWebp, heif: inspectHeif })[format](file);
  if ("name" in file && typeof file.name === "string") {
    const extension = file.name.split(".").pop()?.toLowerCase();
    const expected: Record<string, ImageFormat> = { jpg: "jpeg", jpeg: "jpeg", png: "png", webp: "webp", heic: "heif", heif: "heif" };
    if (extension && expected[extension] !== format) throw invalid();
  }
  return inspection;
}
