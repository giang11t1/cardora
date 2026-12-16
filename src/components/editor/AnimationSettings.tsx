"use client";

import { animationLabels, animationPresets, type AnimationSettings as Settings } from "@/config/animation-presets";
import { EffectEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { effectMinimumPlan } from "@/lib/entitlement-labels";

export function AnimationSettings({ value, onChange, onReplay, hideToggle = false }: { value: Settings; onChange: (value: Settings) => void; onReplay: () => void; hideToggle?: boolean }) {
  const patch = (change: Partial<Settings>) => onChange({ ...value, ...change });
  return <div className="animation-settings">
    {!hideToggle && <label className="settings-check"><input type="checkbox" checked={value.enabled} onChange={(event) => patch({ enabled: event.target.checked })} /> Bật hiệu ứng</label>}
    <label><span className="entitlement-control-heading">Hiệu ứng <EffectEntitlementLabel kind="animation" id={value.preset} /></span><select value={value.preset} onChange={(event) => patch({ preset: event.target.value as Settings["preset"] })}>{animationPresets.map((preset) => {
      const plan = effectMinimumPlan("animation", preset);
      return <option value={preset} key={preset}>{animationLabels[preset]}{plan ? ` · ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : ""}</option>;
    })}</select></label>
    <label>Thời lượng: {value.duration} giây<input type="range" min={0.1} max={12} step={0.1} value={value.duration} onChange={(event) => patch({ duration: Number(event.target.value) })} /></label>
    <label>Độ trễ: {value.delay} giây<input type="range" min={0} max={5} step={0.1} value={value.delay} onChange={(event) => patch({ delay: Number(event.target.value) })} /></label>
    <label>Nhịp chuyển động<select value={value.easing} onChange={(event) => patch({ easing: event.target.value as Settings["easing"] })}><option value="easeOut">Dịu dần</option><option value="easeInOut">Êm hai đầu</option><option value="linear">Đều</option></select></label>
    <label>Kích hoạt<select value={value.trigger} onChange={(event) => patch({ trigger: event.target.value as Settings["trigger"] })}><option value="on-scroll">Khi cuộn đến</option><option value="on-load">Khi tải thiệp</option><option value="on-click">Khi chạm nội dung</option><option value="continuous">Liên tục khi nhìn thấy</option></select></label>
    <label>Lặp lại<input type="number" min={0} max={10} value={value.repeat} onChange={(event) => patch({ repeat: Math.min(10, Math.max(0, Number(event.target.value))) })} /></label>
    <label>Hướng chuyển động<select value={value.direction} onChange={(event) => patch({ direction: event.target.value as Settings["direction"] })}><option value="normal">Thuận</option><option value="reverse">Ngược</option><option value="alternate">Qua lại</option></select></label>
    <label>Phần cần nhìn thấy: {Math.round(value.threshold * 100)}%<input type="range" min={0} max={0.8} step={0.05} value={value.threshold} onChange={(event) => patch({ threshold: Number(event.target.value) })} /></label>
    <label>Cường độ: {Math.round(value.intensity * 100)}%<input type="range" min={0} max={1} step={0.05} value={value.intensity} onChange={(event) => patch({ intensity: Number(event.target.value) })} /></label>
    <button className="button button-outline" onClick={onReplay} type="button">Chạy thử hiệu ứng</button>
  </div>;
}
