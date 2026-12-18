"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { isPublicInvitationAssetUrl, type GalleryImage } from "@/lib/wedding-modules";
import { localImageRepository } from "@/lib/wedding-images";
import { useImageTransform } from "../image-transforms";
import type { ImageTransform } from "@/lib/image-transform";

export function ModulePhoto({ image, zoom = 1, eager = false, transform }: { image: Pick<GalleryImage, "src" | "alt" | "crop" | "aspectRatio" | "focalX" | "focalY">; zoom?: number; eager?: boolean; transform?: ImageTransform }) {
  const [local, setLocal] = useState<{ source: string; url?: string; error?: string } | null>(null);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const isLocal = image.src.startsWith("local-image:");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isLocal) return;
    let active = true;
    let url: string | undefined;
    const load = () => {
      localImageRepository.read(image.src).then((blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob); setLocal({ source: image.src, url });
      }).catch((failure: unknown) => { if (active) setLocal({ source: image.src, error: failure instanceof Error ? failure.message : "Không đọc được ảnh." }); });
    };
    let observer: IntersectionObserver | undefined;
    if (eager) load();
    else {
      observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { observer?.disconnect(); load(); } }, { rootMargin: "200px" });
      if (root.current) observer.observe(root.current);
    }
    return () => { active = false; observer?.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [image.src, isLocal, eager]);
  const result = local?.source === image.src ? local : null;
  const source = isLocal ? result?.url : image.src;
  const imageRef = useImageTransform(image.src, undefined, transform, source);
  const error = result?.error ?? (failedSource === image.src ? "Không tải được ảnh. Hãy thay ảnh trong trình chỉnh sửa." : null);
  return <div ref={root} className="module-photo" style={{ aspectRatio: image.aspectRatio }}>
    {error ? <span role="status">{error}</span> : source ? <Image ref={imageRef} src={source} alt={image.alt} fill sizes="(max-width: 640px) 95vw, (max-width: 1000px) 50vw, 33vw" unoptimized={isLocal || isPublicInvitationAssetUrl(image.src)} style={{ objectFit: image.crop, objectPosition: `${image.focalX}% ${image.focalY}%`, transform: `scale(${zoom})` }} onError={() => setFailedSource(image.src)} /> : <span role="status">Đang mở ảnh…</span>}
  </div>;
}
