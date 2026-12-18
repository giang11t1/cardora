"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { fallingLabels, fallingPresets, resolveFallingEffects, type FallingEffects, type WeddingEffects } from "@/config/animation-presets";
import { EffectEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { EffectsPresetGrid, EffectsSubpanel } from "./EffectsSubpanel";
import { FallingEffectAsset } from "../wedding/effects/FallingEffectAsset";

export function FallingEffectsSettings({ value, onChange, onBack, onUndo, onRedo, canUndo, canRedo }: {
  value: WeddingEffects; onChange: (value: WeddingEffects) => void; onBack: () => void;
  onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  const { t } = useAppLocale();
  const falling = resolveFallingEffects(value);
  const patch = (change: Partial<FallingEffects>) => onChange({ ...value, falling: { ...falling, ...change } });
  return <EffectsSubpanel title={t("Hiệu ứng rơi")} onBack={onBack} enabled={falling.enabled && falling.preset !== "none"} onEnabledChange={(enabled) => patch({ enabled, ...(enabled && falling.preset === "none" ? { preset: "hearts" } : {}) })} toggleLabel="Hiện trên thiệp">
    <EffectsPresetGrid>{fallingPresets.map((preset) => <button type="button" key={preset} title={t(fallingLabels[preset])} aria-pressed={falling.preset === preset} onClick={() => patch({ preset, enabled: preset !== "none" })}><span className="falling-preset-icon" aria-hidden="true"><FallingEffectAsset preset={preset} />{preset === "hearts-snow" && <FallingEffectAsset preset={preset} index={1} />}</span>{t(fallingLabels[preset])}<EffectEntitlementLabel kind="falling" id={preset} decorative /></button>)}</EffectsPresetGrid>
    <label><T text={"Mật độ"} /><select value={falling.density} onChange={(event) => patch({ density: event.target.value as FallingEffects["density"] })}><option value="low"><T text={"Ít"} /></option><option value="medium"><T text={"Vừa phải"} /></option><option value="high"><T text={"Nhiều"} /></option></select></label>
    <label><T text={"Tốc độ"} /><select value={falling.speed} onChange={(event) => patch({ speed: event.target.value as FallingEffects["speed"] })}><option value="slow"><T text={"Chậm"} /></option><option value="normal"><T text={"Bình thường"} /></option><option value="fast"><T text="Nhanh" /></option></select></label>
    <label><T text={"Kích thước icon"} /><input type="range" min="0.5" max="2" step="0.1" value={falling.size} onChange={(event) => patch({ size: Number(event.target.value) })} /></label>
    <label><T text={"Độ trong suốt"} /><input type="range" min="0.1" max="1" step="0.1" value={falling.opacity} onChange={(event) => patch({ opacity: Number(event.target.value) })} /></label>
    <label className="settings-check"><input type="checkbox" checked={falling.loop} onChange={(event) => patch({ loop: event.target.checked })} /> <T text={"Lặp lại liên tục"} /></label>
    <div className="falling-history"><button type="button" disabled={!canUndo} onClick={onUndo}><T text={"Hoàn tác"} /></button><button type="button" disabled={!canRedo} onClick={onRedo}><T text={"Làm lại"} /></button></div>
    <p className="form-hint"><T text={"Chuyển động được giảm khi thiết bị bật chế độ giảm chuyển động."} /></p>
  </EffectsSubpanel>;
}
