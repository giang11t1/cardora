"use client";

import Image from "next/image";
import { motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ImageOff } from "lucide-react";
import { isPublicInvitationAssetUrl } from "@/lib/wedding-modules";

export function Entrance({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return <motion.div className={className} initial={reduced ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>{children}</motion.div>;
}

export function Photo({ src, alt, className = "", sizes = "(max-width: 768px) 100vw, 50vw", preload = false }: { src: string; alt: string; className?: string; sizes?: string; preload?: boolean }) {
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; setFailed(false); };
  }, [src]);
  return <div className={`photo ${className}`}>
    {failed ? <div className="photo-fallback" role="img" aria-label={alt}><ImageOff size={24} /><span>Không tải được ảnh</span></div> : <Image src={src} alt={alt} fill sizes={sizes} preload={preload} unoptimized={isPublicInvitationAssetUrl(src)} onError={() => { if (active.current) setFailed(true); }} />}
  </div>;
}
