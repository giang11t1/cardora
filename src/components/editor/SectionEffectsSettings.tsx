"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { animationLabels, type AnimationSettings as Settings } from "@/config/animation-presets";
import { EffectEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { AnimationSettings } from "./AnimationSettings";
import { EffectsPresetGrid, EffectsSubpanel } from "./EffectsSubpanel";

export const entranceChoices: { name: string; description: string; preset: Settings["preset"] | null; icon: string }[] = [
  { name: "Thanh lịch", description: "Nâng nhẹ và hiện dần", preset: "fade-up", icon: "✧" },
  { name: "Tươi mới", description: "Chuyển động từ bên", preset: "slide-left", icon: "↗" },
  { name: "Nhẹ nhàng", description: "Hiện dần chậm rãi", preset: "fade-in", icon: "◌" },
  { name: "Nổi bật", description: "Phóng vào tinh tế", preset: "zoom-in", icon: "◇" },
  { name: "Tối giản", description: "Chữ xuất hiện nhẹ", preset: "typewriter", icon: "Aa" },
  { name: "Lãng mạn", description: "Chuyển động lơ lửng", preset: "floating", icon: "♡" },
  { name: "Sống động", description: "Chuyển động nhún", preset: "bounce", icon: "✿" },
  { name: "Điện ảnh", description: "Chuyển động ảnh chậm", preset: "ken-burns", icon: "▣" },
  { name: "Bay bổng", description: "Lơ lửng dịu dàng", preset: "floating", icon: "≈" },
  { name: "Vòng xoay", description: "Xoay nhẹ khi xuất hiện", preset: "rotate-in", icon: "◒" },
  { name: "Không hiệu ứng", description: "Nội dung luôn hiển thị", preset: null, icon: "—" },
];
const continuousChoices = [
  { name: "Lơ lửng", preset: "floating", icon: "≈" },
  { name: "Nhún nhẹ", preset: "bounce", icon: "✿" },
  { name: "Ảnh điện ảnh", preset: "ken-burns", icon: "▣" },
] as const;

export function SectionEffectsSettings({ category, value, section, sections, selected, scope, onSection, onSelect, onScope, onChange, onApply, onPreview, onBack }: {
  category: "entrance" | "continuous"; value: Settings; section: string; sections: Record<string, string>;
  selected: number | null; scope: "section" | "all"; onSection: (section: string) => void;
  onSelect: (index: number) => void; onScope: (scope: "section" | "all") => void;
  onChange: (value: Settings) => void; onApply: (value: Settings, all: boolean) => void;
  onPreview: (value: Settings) => void; onBack: () => void;
}) {
  const { t } = useAppLocale();
  const entrance = category === "entrance";
  const current = selected ?? entranceChoices.findIndex((choice) => value.enabled ? choice.preset === value.preset : choice.preset === null);
  const choice = entranceChoices[current] ?? { description: animationLabels[value.preset], preset: value.enabled ? value.preset : null };
  const patch = (change: Partial<Settings>) => onChange({ ...value, ...change });
  return <EffectsSubpanel title={entrance ? "Hiệu ứng xuất hiện" : "Hiệu ứng liên tục"} onBack={onBack} enabled={value.enabled} onEnabledChange={(enabled) => patch({ enabled })}>
    <EffectsPresetGrid>{entrance ? entranceChoices.map((item, index) => <button key={item.name} type="button" title={t(item.description)} aria-pressed={current === index} onClick={() => { onSelect(index); onApply({ ...value, enabled: item.preset !== null, preset: item.preset ?? value.preset }, scope === "all"); }}><span aria-hidden="true">{item.icon}</span>{t(item.name)}{item.preset && <EffectEntitlementLabel kind="animation" id={item.preset} decorative />}</button>) : continuousChoices.map((item) => <button key={item.preset} type="button" aria-pressed={value.enabled && value.preset === item.preset} onClick={() => { const next = { ...value, preset: item.preset, enabled: true }; onChange(next); onPreview(next); }}><span aria-hidden="true">{item.icon}</span>{t(item.name)}<EffectEntitlementLabel kind="animation" id={item.preset} decorative /></button>)}</EffectsPresetGrid>
    {entrance && <p className="effect-description">{t(choice.description)}</p>}
    <label><T text={"Phần thiệp"} /><select value={section} onChange={(event) => onSection(event.target.value)}>{Object.entries(sections).map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}</select></label>
    {entrance ? <>
      <label><T text={"Áp dụng cho"} /><select value={scope} onChange={(event) => onScope(event.target.value === "all" ? "all" : "section")}><option value="section"><T text={"Phần thiệp đang chọn"} /></option><option value="all"><T text={"Toàn bộ thiệp"} /></option></select></label>
      <button className="effect-apply" type="button" onClick={() => onApply({ ...value, enabled: choice.preset !== null, preset: choice.preset ?? value.preset }, scope === "all")}><T text={"Áp dụng"} /></button>
      <AnimationSettings value={value} onChange={onChange} onReplay={() => onPreview(value)} hideToggle />
    </> : <div className="animation-settings">
      <label><T text={"Thời lượng:"} /> {value.duration} <T text={"giây"} /><input type="range" min="0.1" max="12" step="0.1" value={value.duration} onChange={(event) => patch({ duration: Number(event.target.value) })} /></label>
      <label><T text={"Tốc độ"} /><select value={value.duration >= 7 ? "slow" : value.duration >= 3 ? "normal" : "fast"} onChange={(event) => patch({ duration: event.target.value === "slow" ? 9 : event.target.value === "fast" ? 2 : 5 })}><option value="slow"><T text={"Chậm"} /></option><option value="normal"><T text={"Bình thường"} /></option><option value="fast"><T text="Nhanh" /></option></select></label>
      <label><T text={"Độ trễ:"} /> {value.delay} <T text={"giây"} /><input type="range" min="0" max="5" step="0.1" value={value.delay} onChange={(event) => patch({ delay: Number(event.target.value) })} /></label>
      <label><T text={"Hướng chuyển động"} /><select value={value.direction} onChange={(event) => { const direction = event.target.value; if (direction === "normal" || direction === "reverse" || direction === "alternate") patch({ direction }); }}><option value="normal"><T text={"Thuận"} /></option><option value="reverse"><T text={"Ngược"} /></option><option value="alternate"><T text={"Qua lại"} /></option></select></label>
      <label><T text={"Cường độ:"} /> {Math.round(value.intensity * 100)}%<input type="range" min="0" max="1" step="0.05" value={value.intensity} onChange={(event) => patch({ intensity: Number(event.target.value) })} /></label>
      <label className="settings-check"><input type="checkbox" checked={value.trigger === "continuous"} onChange={(event) => patch({ trigger: event.target.checked ? "continuous" : "on-scroll" })} /> <T text={"Lặp lại liên tục"} /></label>
    </div>}
  </EffectsSubpanel>;
}
