"use client";

import { useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronUp, Layers3, Monitor, MoreHorizontal, Smartphone, X, type LucideIcon } from "lucide-react";
import { T, useAppLocale } from "@/components/i18n/LocaleProvider";

export type EditorSheetSize = "collapsed" | "medium" | "expanded";
export type EditorPreviewMode = "mobile" | "desktop";
export interface EditorTool<Id extends string> { id: Id; label: string; icon: LucideIcon }

export function EditorTopbar({ children }: { children: ReactNode }) {
  return <header className="editor-topbar">{children}</header>;
}

export function editorPreviewLayout(mode: EditorPreviewMode, zoom: number, availableWidth: number, mobileViewport: boolean) {
  const canvasWidth = mode === "mobile" ? 390 : 1000;
  const baseScale = mode === "mobile" ? 460 / 390 : 1;
  const fitScale = Math.max(0.05, (availableWidth - (mobileViewport ? 0 : 40)) / canvasWidth);
  const previewScale = Math.min(zoom / 100 * baseScale, fitScale);
  return {
    canvasWidth, previewScale,
    effectiveZoom: Math.round(previewScale / baseScale * 100),
    fitZoom: Math.max(25, Math.min(200, Math.floor(fitScale / baseScale * 100))),
  };
}

export function EditorTools<Id extends string>({ tools, tool, onSelect, panelOpen, onPanelOpen, sheetSize, onSheetSize,
  mobileViewport, moreTools, onMoreTools, panelContent, children, disabled = false }: {
  tools: readonly EditorTool<Id>[]; tool: Id; onSelect: (id: Id) => void;
  panelOpen: boolean; onPanelOpen: (open: boolean) => void; sheetSize: EditorSheetSize; onSheetSize: (size: EditorSheetSize) => void;
  mobileViewport: boolean; moreTools: boolean; onMoreTools: (open: boolean) => void;
  panelContent: RefObject<HTMLDivElement | null>; children: ReactNode; disabled?: boolean;
}) {
  const { t } = useAppLocale();
  const dragStart = useRef<number | null>(null);
  return <>
    <nav className="editor-toolrail" aria-label={t("Công cụ thiết kế")}>
      {tools.map(({ id, label, icon: Icon }, index) => <button className={index > 3 ? "editor-secondary-tool" : undefined} key={id}
        type="button" aria-pressed={tool === id && panelOpen} onClick={() => onSelect(id)}>
        <Icon size={20} strokeWidth={1.6} /><span>{t(label)}</span>
      </button>)}
      <button type="button" className="editor-more-tools" aria-expanded={moreTools} aria-label={t("Thêm công cụ")}
        onClick={() => onMoreTools(!moreTools)}><MoreHorizontal size={20} /><span><T text="Thêm" /></span></button>
    </nav>
    {moreTools && <div className="editor-more-tools-menu" aria-label={t("Công cụ khác")}>
      {tools.slice(4).map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => onSelect(id)}>
        <Icon size={18} />{t(label)}
      </button>)}
    </div>}
    <aside className={`editor-toolpanel${panelOpen ? "" : " is-collapsed"}`} data-sheet={sheetSize} aria-label={t("Bảng công cụ")}>
      <div className="editor-sheet-handle" onPointerDown={(event) => {
        dragStart.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerUp={(event) => {
        if (dragStart.current === null) return;
        const delta = event.clientY - dragStart.current;
        dragStart.current = null;
        if (Math.abs(delta) < 30) return;
        const sizes = ["collapsed", "medium", "expanded"] as const;
        onSheetSize(sizes[Math.max(0, Math.min(2, sizes.indexOf(sheetSize) + (delta < 0 ? 1 : -1)))]);
        onPanelOpen(true);
      }} onPointerCancel={() => { dragStart.current = null; }}><span /></div>
      <div className="editor-panel-heading"><div><span><T text="Công cụ" /></span><h2>{t(tools.find((item) => item.id === tool)?.label ?? "")}</h2></div>
        <div className="editor-sheet-actions">
          <button type="button" aria-label={t("Mở rộng bảng công cụ")} onClick={() => {
            onPanelOpen(true); onSheetSize(sheetSize === "collapsed" ? "medium" : "expanded");
          }}><ChevronUp size={20} /></button>
          <button type="button" aria-label={t("Thu gọn bảng công cụ")} onClick={() => mobileViewport
            ? onSheetSize(sheetSize === "expanded" ? "medium" : "collapsed") : onPanelOpen(false)}><ChevronLeft size={20} /></button>
          <button type="button" aria-label={t("Đóng bảng công cụ")} onClick={() => {
            onPanelOpen(false); onSheetSize("collapsed");
          }}><X size={20} /></button>
        </div>
      </div>
      <div ref={panelContent} className="editor-panel-content" inert={disabled}>{children}</div>
    </aside>
    {!panelOpen && <button className="editor-expand-panel" type="button" onClick={() => onPanelOpen(true)}
      aria-label={t("Mở bảng công cụ")}><ChevronLeft size={18} /></button>}
  </>;
}

export function EditorPreviewCanvas({ templateName, cover, mode, onMode, canvasScroll, frame, iframe, revision, height, layout, onZoom, onReplay, onCanvasClick, children }: {
  templateName: string; cover: boolean; mode: EditorPreviewMode; onMode: (mode: EditorPreviewMode) => void;
  canvasScroll: RefObject<HTMLDivElement | null>; frame: RefObject<HTMLIFrameElement | null>;
  iframe: Omit<ComponentProps<"iframe">, "ref" | "style">; height: number; layout: ReturnType<typeof editorPreviewLayout>;
  revision?: number;
  onZoom: (zoom: number) => void; onReplay: () => void; onCanvasClick?: () => void; children?: ReactNode;
}) {
  const { t } = useAppLocale();
  const { canvasWidth, previewScale, effectiveZoom, fitZoom } = layout;
  return <section className="editor-canvas" aria-label={t("Bản thiết kế thiệp")}>
    <div className="editor-canvas-bar"><div><Layers3 size={16} />{t(cover ? "Thiết kế trang bìa" : "Thiệp hoàn chỉnh")}<span>· {templateName}</span></div>
      <div className="editor-device-switch" role="group" aria-label={t("Kích thước xem trước")}>
        <button aria-label={t("Điện thoại")} aria-pressed={mode === "mobile"} onClick={() => onMode("mobile")}><Smartphone size={16} /><span><T text="Điện thoại" /></span></button>
        <button aria-label={t("Máy tính")} aria-pressed={mode === "desktop"} onClick={() => onMode("desktop")}><Monitor size={16} /><span><T text="Máy tính" /></span></button>
      </div>
    </div>
    <div className="editor-canvas-scroll" ref={canvasScroll} onClick={onCanvasClick}>
      <div className="editor-preview-stage">
        <div className={`editor-preview-frame ${mode}`} style={{ width: canvasWidth * previewScale, height: (height || 150) * previewScale }}>
          <iframe key={revision} {...iframe} ref={frame} allow="autoplay" style={{ width: canvasWidth, height: height || undefined, transform: `scale(${previewScale})`, transformOrigin: "top left" }} />
        </div>
      </div>
    </div>
    <div className="editor-canvas-controls" role="group" aria-label={t("Thu phóng bản xem trước")}>
      <button onClick={onReplay} aria-label={t("Mở lại thiệp từ đầu")}>↻</button>
      <button onClick={() => onZoom(Math.max(25, effectiveZoom - 25))} disabled={effectiveZoom <= 25} aria-label={t("Thu nhỏ")}>−</button>
      <button onClick={() => onZoom(100)} aria-label={t("Đặt lại thu phóng")}>{effectiveZoom}%</button>
      <button onClick={() => onZoom(Math.min(200, effectiveZoom + 25))} disabled={effectiveZoom >= Math.min(200, fitZoom)} aria-label={t("Phóng to")}>+</button>
      <button onClick={() => onZoom(fitZoom)}><T text="Vừa màn hình" /></button>
    </div>
    {children}
  </section>;
}
