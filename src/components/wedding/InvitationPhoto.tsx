"use client";

import Image from "next/image";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ImageOff } from "lucide-react";
import { localImageRepository } from "@/lib/wedding-images";
import { isPublicInvitationAssetUrl } from "@/lib/wedding-modules";
import { useImageTransform } from "./image-transforms";

const ImageOverrides = createContext<Record<string, string>>({});
export function useInvitationImageOverride(id: string) {
  return useContext(ImageOverrides)[id];
}
export function InvitationImageProvider({ value, children }: { value: Record<string, string>; children: ReactNode }) {
  return <ImageOverrides.Provider value={value}>{children}</ImageOverrides.Provider>;
}

export function InvitationPhoto({ src, alt, imageId = "hero", fallbackImageId, className = "", sizes = "(max-width: 768px) 100vw, 50vw", preload = false }: { src: string; alt: string; imageId?: string; fallbackImageId?: string; className?: string; sizes?: string; preload?: boolean }) {
  const overrides = useContext(ImageOverrides);
  const inherited = overrides[imageId] === undefined && fallbackImageId !== undefined;
  const source = overrides[imageId] ?? (fallbackImageId ? overrides[fallbackImageId] : undefined) ?? src;
  return <div className={`photo ${className}`} data-invitation-image-id={imageId}>
    <InvitationPhotoContent key={source} source={source} alt={alt} sizes={sizes} preload={preload} imageId={imageId} fallbackImageId={inherited ? fallbackImageId : undefined} />
  </div>;
}

function InvitationPhotoContent({ source, alt, sizes, preload, imageId, fallbackImageId }: { source: string; alt: string; sizes: string; preload: boolean; imageId: string; fallbackImageId?: string }) {
  const [local, setLocal] = useState<{ source: string; url?: string; error?: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!source.startsWith("local-image:")) return;
    let active = true;
    let url: string | undefined;
    localImageRepository.read(source).then((blob) => {
      if (active) { url = URL.createObjectURL(blob); setLocal({ source, url }); }
    }).catch((error: unknown) => { if (active) setLocal({ source, error: error instanceof Error ? error.message : "Không đọc được ảnh." }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [source]);
  const result = local?.source === source ? local : null;
  const resolved = source.startsWith("local-image:") ? result?.url : source;
  const ref = useImageTransform(source, imageId, undefined, resolved, fallbackImageId);
  return failed === source || result?.error ? <div className="photo-fallback" role="img" aria-label={alt}><ImageOff size={24} /><span>{result?.error ?? "Không tải được ảnh"}</span></div> : resolved && <Image ref={ref} src={resolved} alt={alt} fill sizes={sizes} preload={preload} unoptimized={source.startsWith("local-image:") || isPublicInvitationAssetUrl(source)} onError={() => setFailed(source)} />;
}
