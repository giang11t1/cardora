import { T } from "@/components/i18n/LocaleProvider";

export function PageSkeleton({ label = "Đang tải…", compact = false }: { label?: string; compact?: boolean }) {
  return <div className={`page-skeleton${compact ? " page-skeleton-compact" : ""}`} role="status" aria-busy="true">
    <span className="sr-only"><T text={label} /></span>
    <div className="page-skeleton-title" aria-hidden="true" />
    <div className="page-skeleton-subtitle" aria-hidden="true" />
    <div className="page-skeleton-cards" aria-hidden="true"><div /><div /><div /></div>
    <div className="page-skeleton-panel" aria-hidden="true" />
  </div>;
}
