"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import type { InvitationImage } from "@/lib/invitation-images";
import { localImageRepository } from "@/lib/wedding-images";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";

export function QuickImages({ images, onReplace, onSelect, selectedId }: { images: InvitationImage[]; onReplace: (id: string, src: string) => boolean; onSelect: (id: string) => void; selectedId?: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = useRef({ images, onReplace });
  const uploading = useRef(false);
  useLayoutEffect(() => { current.current = { images, onReplace }; }, [images, onReplace]);
  const replace = async (id: string, file?: File) => {
    if (!file || uploading.current) return;
    uploading.current = true;
    setBusy(true); setError("");
    let src: string | undefined;
    try {
      src = await localImageRepository.upload(file);
      if (!current.current.images.some((image) => image.id === id) || !current.current.onReplace(id, src)) throw new Error("Không lưu được ảnh thay thế. Hãy kiểm tra bộ nhớ và thử lại.");
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Không thay được ảnh.";
      if (src) {
        try { await localImageRepository.remove(src); }
        catch (cleanup) { setError(`${message} ${cleanup instanceof Error ? cleanup.message : "Không xóa được ảnh tải lên."}`); setBusy(false); return; }
      }
      setError(message);
    } finally { uploading.current = false; setBusy(false); }
  };
  return <div className="quick-images-list">
    {images.map((image, index) => <div className="quick-image" key={image.id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void replace(image.id, event.dataTransfer.files[0]); }}>
      <button type="button" aria-pressed={selectedId === image.id} onClick={() => onSelect(image.id)} aria-label={image.section === "Album ảnh" ? `Xem ảnh ${images.filter((item) => item.section === "Album ảnh").indexOf(image) + 1} trong album` : `Xem ${image.alt}`}><ModulePhoto image={image} /></button>
      <label title="Thay ảnh"><ImagePlus size={15} /><span className="sr-only">Thay ảnh {index + 1}</span><input disabled={busy} type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { void replace(image.id, event.target.files?.[0]); event.target.value = ""; }} /></label>
      <span className="quick-image-section">{image.section}</span>
    </div>)}
    {busy && <span role="status">Đang lưu ảnh…</span>}
    {error && <span role="alert">{error}</span>}
  </div>;
}
