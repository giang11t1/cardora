"use client";

import type { ReactNode } from "react";

export function EffectsSubpanel({ title, onBack, enabled, onEnabledChange, toggleLabel = "Bật hiệu ứng", children }: {
  title: string; onBack: () => void; enabled: boolean; onEnabledChange: (enabled: boolean) => void; toggleLabel?: string; children: ReactNode;
}) {
  return <section className="effects-subpanel" aria-label={title}>
    <button className="falling-back" type="button" onClick={onBack}>‹ Quay lại hiệu ứng</button>
    <h3>{title}</h3>
    <label className="settings-check"><input type="checkbox" checked={enabled} onChange={(event) => onEnabledChange(event.target.checked)} /> {toggleLabel}</label>
    <h4>Kiểu hiệu ứng</h4>
    {children}
  </section>;
}

export function EffectsPresetGrid({ children }: { children: ReactNode }) {
  return <div className="falling-grid">{children}</div>;
}
