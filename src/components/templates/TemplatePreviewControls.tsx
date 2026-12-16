"use client";

import { ExternalLink, Pause, Play, RotateCcw } from "lucide-react";
import type { PreviewCommand, PreviewState } from "@/lib/preview-message-types";

export function TemplatePreviewControls({ state, send, demoUrl }: { state: PreviewState | null; send: (command: PreviewCommand["command"]) => void; demoUrl: string }) {
  return <div className="live-preview-controls" aria-label="Điều khiển bản xem trước">
    <button disabled={!state || state.reducedMotion} aria-pressed={state?.playing ?? false} onClick={() => send(state?.playing ? "pause" : "play")} title={state?.reducedMotion ? "Đã tắt tự cuộn theo cài đặt giảm chuyển động" : undefined}>{state?.playing ? <Pause size={17} /> : <Play size={17} />}{state?.playing ? "Tạm dừng" : "Tự cuộn"}</button>
    <button disabled={!state} onClick={() => send("restart")} aria-label="Phát lại từ đầu"><RotateCcw size={17} /></button>
    <a href={demoUrl} target="_blank" rel="noopener noreferrer" aria-label="Mở demo toàn màn hình trong thẻ mới"><ExternalLink size={17} /></a>
  </div>;
}
