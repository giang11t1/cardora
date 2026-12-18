"use client";

import { useLayoutEffect, useRef } from "react";
import { ImagePlus } from "lucide-react";
import type { InvitationImage } from "@/lib/invitation-images";
import { IMAGE_ACCEPT } from "@/lib/wedding-images";
import { ImageUploadQueue, useImageUploads } from "../editor/ImageUploadQueue";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";

export function QuickImages({ images, onReplace, onSelect, selectedId }: { images: InvitationImage[]; onReplace: (id: string, src: string) => boolean; onSelect: (id: string) => void; selectedId?: string | null }) {
  const uploads = useImageUploads();
  const current = useRef({ images, onReplace });
  useLayoutEffect(() => { current.current = { images, onReplace }; }, [images, onReplace]);
  const replace = (id: string, file?: File) => {
    if (!file || uploads.busy) return;
    return uploads.upload([file], (_, src) => current.current.images.some((image) => image.id === id) && current.current.onReplace(id, src));
  };
  return <div className="quick-images-list">
    {images.map((image, index) => <div className="quick-image" key={image.id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void replace(image.id, event.dataTransfer.files[0]); }}>
      <button type="button" aria-pressed={selectedId === image.id} onClick={() => onSelect(image.id)} aria-label={image.section === "Album ảnh" ? `Xem ảnh ${images.filter((item) => item.section === "Album ảnh").indexOf(image) + 1} trong album` : `Xem ${image.alt}`}><ModulePhoto image={image} /></button>
      <label title="Thay ảnh"><ImagePlus size={15} /><span className="sr-only">Thay ảnh {index + 1}</span><input disabled={uploads.busy} type="file" accept={IMAGE_ACCEPT} onChange={(event) => { void replace(image.id, event.target.files?.[0]); event.target.value = ""; }} /></label>
      <span className="quick-image-section">{image.section}</span>
    </div>)}
    <ImageUploadQueue queue={uploads} />
  </div>;
}
