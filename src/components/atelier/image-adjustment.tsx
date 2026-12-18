"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { InvitationImage } from "@/lib/invitation-images";
import { clampImageTransform, defaultImageTransform, imageGeometry, zoomImageAt, type ImageSize, type ImageTransform } from "@/lib/image-transform";
import { localImageRepository } from "@/lib/wedding-images";
import { isPublicInvitationAssetUrl } from "@/lib/wedding-modules";
import { attachImageTouchGestures, type ImageTouchPoint } from "@/lib/image-touch-gestures";
import { createImageTransformRenderer } from "../wedding/image-transforms";
import "./image-adjustment.css";

export type ImageAdjustmentTarget = {
  image: InvitationImage;
  aspectRatio: number;
  borderRadius: string;
  clipPath: string;
  initial: ImageTransform;
  frame: HTMLElement;
  touches?: ImageTouchPoint[];
};

export function imageAdjustmentTarget(iframe: HTMLIFrameElement | null, image: InvitationImage, saved?: ImageTransform): ImageAdjustmentTarget | null {
  const owner = Array.from(iframe?.contentDocument?.querySelectorAll<HTMLElement>("[data-gallery-image-id], [data-invitation-image-id]") ?? [])
    .find((element) => (element.dataset.galleryImageId ? `gallery:${element.dataset.galleryImageId}` : element.dataset.invitationImageId) === image.id);
  const img = owner?.querySelector("img");
  const frame = img?.parentElement;
  if (!img || !frame || !img.naturalWidth || !frame.clientWidth || !frame.clientHeight) return null;
  const view = iframe!.contentWindow!;
  const style = view.getComputedStyle(frame);
  const imageStyle = view.getComputedStyle(img);
  const fit: ImageTransform["fit"] = imageStyle.objectFit === "contain" ? "contain" : "cover";
  const hero = frame.closest(".hero-background");
  const legacyScale = hero ? Number.parseFloat(view.getComputedStyle(hero).getPropertyValue("--hero-zoom")) : 1;
  const scale = Number.isFinite(legacyScale) ? Math.max(1, Math.min(3, legacyScale)) : 1;
  const size = { width: frame.clientWidth, height: frame.clientHeight };
  const natural = { width: img.naturalWidth, height: img.naturalHeight };
  const geometry = imageGeometry(size, natural, { ...defaultImageTransform, fit, scale });
  const [x, y] = imageStyle.objectPosition.split(" ").map((value) => value.endsWith("%") ? Number.parseFloat(value) / 100 : 0.5);
  const initial = saved && (!saved.source || saved.source === image.src) ? saved : {
    ...defaultImageTransform, fit, scale,
    positionX: (size.width - geometry.width) * ((x ?? 0.5) - 0.5) / size.width,
    positionY: (size.height - geometry.height) * ((y ?? 0.5) - 0.5) / size.height,
  };
  return { image, aspectRatio: size.width / size.height, borderRadius: style.borderRadius, clipPath: style.clipPath, initial, frame };
}

type Point = { x: number; y: number };
function gesture(points: Map<number, Point>) {
  const [a, b] = [...points.values()];
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a, distance: 0 };
}

export function ImageAdjustment({ target, onApply, onCancel, onReplace }: {
  target: ImageAdjustmentTarget; onApply: (value: ImageTransform) => boolean; onCancel: () => void; onReplace: () => void;
}) {
  const { t } = useAppLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const directFrame = useRef(target.frame);
  const direct = !!target.touches;
  const [value, setValue] = useState(target.initial);
  const current = useRef(value);
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [natural, setNatural] = useState<ImageSize | null>(() => {
    const image = direct && target.frame.querySelector("img");
    return image ? { width: image.naturalWidth, height: image.naturalHeight } : null;
  });
  const [size, setSize] = useState<ImageSize>(() => direct ? { width: target.frame.clientWidth, height: target.frame.clientHeight } : { width: 1, height: 1 });
  const points = useRef(new Map<number, Point>());
  const previous = useRef<ReturnType<typeof gesture> | null>(null);
  const animation = useRef(0);
  const renderer = useRef<ReturnType<typeof createImageTransformRenderer> | null>(null);
  const update = (next: ImageTransform) => {
    const bounded = natural ? clampImageTransform(next, size, natural) : next;
    current.current = bounded;
    cancelAnimationFrame(animation.current);
    animation.current = requestAnimationFrame(() => { renderer.current?.update(current.current); setValue(current.current); });
  };
  const updateRef = useRef(update);
  useLayoutEffect(() => { updateRef.current = update; });
  useLayoutEffect(() => {
    if (!direct) return;
    const element = directFrame.current;
    const image = element.querySelector("img")!;
    const rendering = createImageTransformRenderer(image, element);
    renderer.current = rendering;
    element.dataset.editorAdjusting = "true";
    const touchAction = element.style.touchAction;
    element.style.touchAction = "none";
    const grid = element.ownerDocument.createElement("div");
    grid.className = "editor-image-adjustment-grid";
    grid.setAttribute("aria-hidden", "true");
    element.append(grid);
    rendering.update(current.current);
    const cleanup = attachImageTouchGestures(element, {
      getValue: () => current.current,
      getSize: () => ({ frame: { width: element.clientWidth, height: element.clientHeight }, image: { width: image.naturalWidth, height: image.naturalHeight } }),
      onChange: (next) => updateRef.current(next), alwaysActive: true, initialTouches: target.touches,
    });
    const preventClick = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
    element.addEventListener("click", preventClick, true);
    return () => {
      cleanup(); element.removeEventListener("click", preventClick, true);
      grid.remove(); delete element.dataset.editorAdjusting; element.style.touchAction = touchAction;
      rendering.restore(); renderer.current = null;
    };
  }, [direct, target]);
  useEffect(() => () => { cancelAnimationFrame(animation.current); points.current.clear(); previous.current = null; }, []);
  useEffect(() => {
    const element = dialog.current!;
    const focus = document.activeElement;
    const overflow = document.body.style.overflow;
    if (direct) element.show(); else { element.showModal(); document.body.style.overflow = "hidden"; }
    const prevent = (event: Event) => event.preventDefault();
    element.addEventListener("gesturestart", prevent, { passive: false });
    element.addEventListener("gesturechange", prevent, { passive: false });
    return () => {
      element.removeEventListener("gesturestart", prevent);
      element.removeEventListener("gesturechange", prevent);
      element.close();
      document.body.style.overflow = overflow;
      if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
    };
  }, [direct]);
  useEffect(() => {
    if (direct) return;
    let active = true;
    let url: string | undefined;
    const load = async () => {
      if (target.image.src.startsWith("local-image:")) {
        const blob = await localImageRepository.read(target.image.src);
        if (!active) return;
        url = URL.createObjectURL(blob);
        setSource(url);
      } else if (isPublicInvitationAssetUrl(target.image.src) || target.image.src.startsWith("/") || target.image.src.startsWith("https://")) {
        setSource(target.image.src);
      } else throw new Error("Không mở được nguồn ảnh. Hãy đổi ảnh rồi thử lại.");
    };
    void load().catch((failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : "Không mở được ảnh."); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [target.image.src, direct]);
  useEffect(() => {
    const element = direct ? target.frame : stage.current!;
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
      renderer.current?.update(current.current);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [direct, target.frame]);
  useEffect(() => {
    const element = direct ? target.frame : stage.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!natural) return;
      const rect = element.getBoundingClientRect();
      const next = zoomImageAt(current.current, current.current.scale * Math.exp(-event.deltaY * 0.002), (event.clientX - rect.left) / rect.width - 0.5, (event.clientY - rect.top) / rect.height - 0.5, size, natural);
      updateRef.current(next);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [natural, size, direct, target.frame]);
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (!natural || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    previous.current = gesture(points.current);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!points.current.has(event.pointerId) || !natural) return;
    event.preventDefault(); event.stopPropagation();
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const next = gesture(points.current);
    const before = previous.current!;
    const rect = event.currentTarget.getBoundingClientRect();
    let transform = current.current;
    if (before.distance > 0 && next.distance > 0) transform = zoomImageAt(transform, transform.scale * next.distance / before.distance, (before.x - rect.left) / rect.width - 0.5, (before.y - rect.top) / rect.height - 0.5, size, natural);
    update({ ...transform, positionX: transform.positionX + (next.x - before.x) / rect.width, positionY: transform.positionY + (next.y - before.y) / rect.height });
    previous.current = next;
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    points.current.delete(event.pointerId);
    previous.current = points.current.size ? gesture(points.current) : null;
  };
  const geometry = natural ? imageGeometry(size, natural, value) : null;
  return <dialog ref={dialog} className={`image-adjustment${direct ? " image-adjustment-direct" : ""}`} aria-modal={!direct} aria-labelledby="image-adjustment-title" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    <header><h2 id="image-adjustment-title"><T text={"Căn chỉnh ảnh"} /></h2><button type="button" aria-label={t("Đóng căn chỉnh ảnh")} onClick={onCancel}>×</button></header>
    <p className="image-adjustment-hint"><T text={"Kéo để di chuyển ảnh. Chụm hai ngón tay hoặc dùng thanh thu phóng."} /></p>
    <div className="image-adjustment-workbench" hidden={direct}>
      <div ref={stage} className="image-adjustment-frame" style={{ aspectRatio: target.aspectRatio, borderRadius: target.borderRadius, width: `min(100%, calc((min(42dvh, 340px) - 48px) * ${target.aspectRatio}))` }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {source && geometry && <img className="image-adjustment-outside" src={source} alt="" aria-hidden="true" draggable={false} style={{ width: geometry.width, height: geometry.height, left: geometry.left, top: geometry.top }} />}
        <div className="image-adjustment-crop" style={{ borderRadius: target.borderRadius, clipPath: target.clipPath }}>
          {/* Use the original source: browser decoding also respects mobile EXIF orientation. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {source && <img src={source} alt={target.image.alt} draggable={false} onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
            onError={() => { setNatural(null); setError("Không tải được ảnh. Hãy đổi ảnh rồi thử lại."); }}
            style={geometry ? { width: geometry.width, height: geometry.height, left: geometry.left, top: geometry.top } : { visibility: "hidden" }} />}
          <div className="image-adjustment-grid" aria-hidden="true" />
        </div>
      </div>
    </div>
    <label className="image-adjustment-zoom"><span><T text={"Thu phóng"} /></span><input aria-label={t("Thu phóng ảnh")} type="range" min={100} max={300} step={1} value={Math.round(value.scale * 100)} disabled={!natural || !!error} onChange={(event) => update({ ...current.current, scale: Number(event.target.value) / 100 })} /><output>{Math.round(value.scale * 100)}%</output></label>
    <div className="image-adjustment-tools">
      <button type="button" onClick={onReplace}><T text={"Đổi ảnh"} /></button>
      <button type="button" disabled={!natural} aria-pressed={value.fit === "contain"} onClick={() => update({ ...defaultImageTransform, fit: "contain" })}><T text={"Vừa khung"} /></button>
      <button type="button" disabled={!natural} onClick={() => update({ ...defaultImageTransform })}><T text={"Đặt lại"} /></button>
    </div>
    {error && <p className="form-error" role="alert">{t(error)}</p>}
    <footer><button type="button" onClick={onCancel}><T text={"Hủy"} /></button><button type="button" className="image-adjustment-apply" disabled={!natural} onClick={() => {
      if (onApply({ ...clampImageTransform(current.current, size, natural!), source: target.image.src })) onCancel();
      else setError("Không lưu được căn chỉnh ảnh. Hãy kiểm tra bộ nhớ trình duyệt rồi thử lại.");
    }}><T text={"Hoàn tất"} /></button></footer>
  </dialog>;
}
