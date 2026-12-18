import { z } from "zod";

export const imageTransformSchema = z.object({
  scale: z.number().finite().min(1).max(3),
  positionX: z.number().finite(),
  positionY: z.number().finite(),
  fit: z.enum(["cover", "contain"]),
  source: z.string().max(4096).optional(),
});
export type ImageTransform = z.infer<typeof imageTransformSchema>;
export const defaultImageTransform: ImageTransform = { scale: 1, positionX: 0, positionY: 0, fit: "cover" };
export type ImageSize = { width: number; height: number };

export function imageGeometry(frame: ImageSize, image: ImageSize, transform: ImageTransform) {
  const base = (transform.fit === "cover" ? Math.max : Math.min)(frame.width / image.width, frame.height / image.height);
  const width = image.width * base * transform.scale;
  const height = image.height * base * transform.scale;
  const limitX = Math.max(0, (width - frame.width) / 2 / frame.width);
  const limitY = Math.max(0, (height - frame.height) / 2 / frame.height);
  const positionX = transform.fit === "cover" ? Math.max(-limitX, Math.min(limitX, transform.positionX)) : transform.positionX;
  const positionY = transform.fit === "cover" ? Math.max(-limitY, Math.min(limitY, transform.positionY)) : transform.positionY;
  return { width, height, positionX, positionY, left: (frame.width - width) / 2 + positionX * frame.width, top: (frame.height - height) / 2 + positionY * frame.height };
}

export function clampImageTransform(transform: ImageTransform, frame: ImageSize, image: ImageSize, maximumScale = 3): ImageTransform {
  const value = { ...transform, scale: Math.max(1, Math.min(maximumScale, transform.scale)) };
  const geometry = imageGeometry(frame, image, value);
  return { ...value, positionX: geometry.positionX, positionY: geometry.positionY };
}

export function zoomImageAt(transform: ImageTransform, scale: number, x: number, y: number, frame: ImageSize, image: ImageSize, maximumScale = 3) {
  const current = imageGeometry(frame, image, transform);
  const nextScale = Math.max(1, Math.min(maximumScale, scale));
  const ratio = nextScale / transform.scale;
  return clampImageTransform({
    ...transform, scale: nextScale,
    positionX: (x - (x - current.positionX) * ratio),
    positionY: (y - (y - current.positionY) * ratio),
  }, frame, image, maximumScale);
}
