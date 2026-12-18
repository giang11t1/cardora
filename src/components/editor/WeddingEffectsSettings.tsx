"use client";


import { T } from "@/components/i18n/LocaleProvider";
import type { WeddingEffects } from "@/config/animation-presets";
import { EffectEntitlementLabel } from "@/components/PlanEntitlementLabel";
import { effectMinimumPlan } from "@/lib/entitlement-labels";

export function WeddingEffectsSettings({ value, onChange }: { value: WeddingEffects; onChange: (value: WeddingEffects) => void }) {
  const patch = (change: Partial<WeddingEffects>) => onChange({ ...value, ...change });
  const openingLabels: Record<WeddingEffects["opening"], string> = { none: "Không có", envelope: "Phong bì tình yêu", "traditional-doors": "Cửa song hỷ", "silk-curtain": "Rèm lụa", "cinematic-intro": "Mở màn điện ảnh", "magazine-cover": "Bìa tạp chí", "illustrated-card": "Thiệp minh họa" };
  return <fieldset className="wedding-effects-settings"><legend><T text={"Hiệu ứng toàn thiệp"} /></legend>
    <label><span className="entitlement-control-heading"><T text={"Màn mở thiệp"} /> <EffectEntitlementLabel kind="opening" id={value.opening} /></span><select value={value.opening} onChange={(event) => patch({ opening: event.target.value as WeddingEffects["opening"] })}>{Object.entries(openingLabels).map(([id, label]) => {
      const plan = effectMinimumPlan("opening", id);
      return <option key={id} value={id}><T text={label} />{plan ? ` · ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : ""}</option>;
    })}</select></label>
    {([["hearts", "Cảm xúc khi gửi lời chúc"], ["guestbook", "Lời chúc nổi"], ["scroll", "Chuyển động khi cuộn"]] as const).map(([key, label]) => <label className="settings-check" key={key}><input type="checkbox" checked={value[key]} onChange={(event) => patch({ [key]: event.target.checked })} /><T text={label} /></label>)}
    <label><T text={"Cường độ toàn thiệp:"} /> {Math.round(value.intensity * 100)}%<input type="range" min={0} max={1} step={0.05} value={value.intensity} onChange={(event) => patch({ intensity: Number(event.target.value) })} /></label>
  </fieldset>;
}
