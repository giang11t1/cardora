"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { imageGeometry, type ImageTransform } from "@/lib/image-transform";

const ImageTransforms = createContext<Record<string, ImageTransform>>({});
export function ImageTransformProvider({ value, children }: { value: Record<string, ImageTransform>; children: ReactNode }) {
  return <ImageTransforms.Provider value={value}>{children}</ImageTransforms.Provider>;
}

export function createImageTransformRenderer(image: HTMLImageElement, frame: HTMLElement) {
  const properties = ["width", "height", "left", "top", "right", "bottom", "max-width", "max-height", "object-fit", "object-position", "transform", "transition", "animation"];
  const previous = properties.map((name) => [name, image.style.getPropertyValue(name), image.style.getPropertyPriority(name)]);
  const hero = frame.closest(".hero-background");
  const frameTransform = frame.style.getPropertyValue("transform");
  const frameAnimation = frame.style.getPropertyValue("animation");
  if (hero) {
    frame.style.setProperty("transform", "none", "important");
    frame.style.setProperty("animation", "none", "important");
  }
  return {
    update: (transform: ImageTransform) => {
      if (!image.naturalWidth || !frame.clientWidth || !frame.clientHeight) return;
      const geometry = imageGeometry({ width: frame.clientWidth, height: frame.clientHeight }, { width: image.naturalWidth, height: image.naturalHeight }, transform);
      const styles: Record<string, string> = {
        width: `${geometry.width}px`, height: `${geometry.height}px`, left: `${geometry.left}px`, top: `${geometry.top}px`,
        right: "auto", bottom: "auto", "max-width": "none", "max-height": "none", "object-fit": "contain",
        "object-position": "center", transform: "none", transition: "none", animation: "none",
      };
      Object.entries(styles).forEach(([name, value]) => image.style.setProperty(name, value, "important"));
    },
    restore: () => {
      previous.forEach(([name, value, priority]) => value ? image.style.setProperty(name, value, priority) : image.style.removeProperty(name));
      if (hero) {
        if (frameTransform) frame.style.setProperty("transform", frameTransform); else frame.style.removeProperty("transform");
        if (frameAnimation) frame.style.setProperty("animation", frameAnimation); else frame.style.removeProperty("animation");
      }
    },
  };
}

export function useImageTransform(source: string, id?: string, explicit?: ImageTransform, resolvedSource?: string, fallbackId?: string) {
  const transforms = useContext(ImageTransforms);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = ref.current;
    const frame = image?.parentElement;
    if (!image || !frame) return;
    const owner = frame.closest<HTMLElement>("[data-invitation-image-id], [data-gallery-image-id]");
    const key = id ?? (owner?.dataset.galleryImageId ? `gallery:${owner.dataset.galleryImageId}` : owner?.dataset.invitationImageId);
    const candidate = explicit ?? (key ? transforms[key] : undefined) ?? (fallbackId ? transforms[fallbackId] : undefined);
    const transform = candidate && (!candidate.source || candidate.source === source) ? candidate : undefined;
    if (!transform) return;
    const renderer = createImageTransformRenderer(image, frame);
    const update = () => renderer.update(transform);
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    image.addEventListener("load", update);
    update();
    return () => {
      observer.disconnect();
      image.removeEventListener("load", update);
      renderer.restore();
    };
  }, [source, id, explicit, transforms, resolvedSource, fallbackId]);
  return ref;
}
