"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import type { ReactNode } from "react";

export function EffectsSubpanel({ title, onBack, enabled, onEnabledChange, toggleLabel = "Bật hiệu ứng", children }: {
  title: string; onBack: () => void; enabled: boolean; onEnabledChange: (enabled: boolean) => void; toggleLabel?: string; children: ReactNode;
}) {
  const { t } = useAppLocale();
  return <section className="effects-subpanel" aria-label={t(title)}>
    <button className="falling-back" type="button" onClick={onBack}><T text={"‹ Quay lại hiệu ứng"} /></button>
    <h3>{t(title)}</h3>
    <label className="settings-check"><input type="checkbox" checked={enabled} onChange={(event) => onEnabledChange(event.target.checked)} /> {t(toggleLabel)}</label>
    <h4><T text={"Kiểu hiệu ứng"} /></h4>
    {children}
  </section>;
}

export function EffectsPresetGrid({ children }: { children: ReactNode }) {
  return <div className="falling-grid">{children}</div>;
}
