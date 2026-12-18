"use client";


import { T } from "@/components/i18n/LocaleProvider";
import { useEffect, useState } from "react";
import type { InvitationImage } from "@/lib/invitation-images";
import { localImageRepository, MAX_IMAGE_BYTES, IMAGE_ACCEPT } from "@/lib/wedding-images";
import { ImageUploadQueue, useImageUploads } from "../editor/ImageUploadQueue";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";

export function ImageLibrary({ images, selectedId, onSelect, onReplace, onUpload, onRestore, canRestore, onUndo, onRedo, canUndo, canRedo }: {
  images: InvitationImage[]; selectedId: string | null; onSelect: (id: string) => void; onUpload: () => void;
  onReplace: (id: string, src: string) => boolean; onRestore: () => void; canRestore: boolean;
  onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  const [assets, setAssets] = useState<string[]>([]);
  const uploads = useImageUploads();
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);
  const [version, setVersion] = useState(0);
  const selected = images.find((image) => image.id === selectedId);
  useEffect(() => {
    let active = true;
    localImageRepository.list().then((items) => { if (active) setAssets(items); }).catch((failure: unknown) => {
      if (active) { setHasError(true); setMessage(failure instanceof Error ? failure.message : "Không mở được thư viện ảnh."); }
    });
    return () => { active = false; };
  }, [version, images]);
  const upload = async (files: FileList | File[]) => {
    if (uploads.busy) return;
    await uploads.upload(Array.from(files), () => { setVersion((value) => value + 1); return true; });
  };
  return <div className="image-library">
    <div className="image-upload-zone" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void upload(event.dataTransfer.files); }}>
      <label className="button button-outline"><T text={"Tải ảnh lên"} /><input type="file" multiple accept={IMAGE_ACCEPT} disabled={uploads.busy} onChange={(event) => { if (event.target.files) void upload(event.target.files); event.target.value = ""; }} /></label>
      <p><T text={"Kéo ảnh vào đây · JPEG, PNG, WebP, HEIC/HEIF · tối đa"} /> {MAX_IMAGE_BYTES / 1024 / 1024} <T text={"MB mỗi ảnh"} /></p>
    </div>
    {message && <p role={hasError ? "alert" : "status"}><T text={message} /></p>}
    <ImageUploadQueue queue={uploads} />
    <h3><T text={"Ảnh trong thiệp"} /></h3><p>{images.length} <T text={"ảnh"} /></p>
    <div className="image-library-grid">{images.map((image) => <button key={image.id} type="button" aria-pressed={selectedId === image.id} onClick={() => onSelect(image.id)} aria-label={image.section === "Album ảnh" ? `Chọn ảnh album ${images.filter((item) => item.section === "Album ảnh").indexOf(image) + 1}: ${image.alt}` : `Chọn ${image.alt}`}><ModulePhoto image={image} /><span>{image.section} · {image.src.startsWith("local-image:") ? "Đã thay" : "Ảnh mẫu"}</span></button>)}</div>
    {selected && <div className="image-selected-properties"><h3><T text={"Ảnh đang chọn"} /></h3><p>{selected.alt}</p><ModulePhoto image={selected} /><button type="button" onClick={onUpload}><T text={"Đổi ảnh"} /></button><button type="button" disabled={!canRestore} onClick={onRestore}><T text={"Khôi phục ảnh mặc định"} /></button><div><button type="button" disabled={!canUndo} onClick={onUndo}><T text={"Hoàn tác"} /></button><button type="button" disabled={!canRedo} onClick={onRedo}><T text={"Làm lại"} /></button></div><p><T text={"Chọn một ảnh trong thư viện bên dưới để thay ảnh này."} /></p></div>}
    <h3><T text={"Thư viện ảnh của bạn"} /></h3>
    {!assets.length ? <p><T text={"Ảnh tải lên sẽ xuất hiện tại đây."} /></p> : <div className="image-library-grid">{assets.map((src, index) => <button type="button" key={src} disabled={!selected} onClick={() => { if (selected && !onReplace(selected.id, src)) { setHasError(true); setMessage("Không lưu được ảnh thay thế. Hãy kiểm tra bộ nhớ."); } }} aria-label={`Dùng ảnh đã tải lên ${index + 1}`}><ModulePhoto image={{ src, alt: `Ảnh đã tải lên ${index + 1}`, crop: "cover", aspectRatio: 1, focalX: 50, focalY: 50 }} /></button>)}</div>}
  </div>;
}
