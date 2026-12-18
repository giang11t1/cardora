"use client";

import type { RefObject } from "react";
import { T, useAppLocale } from "../i18n/LocaleProvider";

export function MobilePreviewFrame({ iframe, src, name, loading, failed, retry, onLoad, onError, demoUrl }: {
  iframe: RefObject<HTMLIFrameElement | null>; src: string; name: string; loading: boolean; failed: boolean;
  retry: () => void; onLoad: () => void; onError: () => void; demoUrl: string;
}) {
  const { t } = useAppLocale();
  return <div className="live-phone-frame">
    <div className="live-phone-speaker" aria-hidden="true" />
    {!failed && <iframe ref={iframe} src={src} title={`${t("Thiệp cưới trực tiếp")} ${name}`} onLoad={onLoad} onError={onError} allow="autoplay" />}
    {loading && !failed && <div className="live-preview-skeleton" role="status"><div /><span /><span /><div /><p><T text="Đang mở lời mời…" /></p></div>}
    {failed && <div className="live-preview-failure" role="alert"><h3><T text="Chưa mở được lời mời." /></h3><p><T text="Kết nối có thể bị gián đoạn. Thử lại hoặc mở demo trong thẻ mới." /></p><button className="button" onClick={retry}><T text="Thử lại" /></button><a href={demoUrl} target="_blank" rel="noopener noreferrer"><T text="Mở demo trực tiếp" /></a></div>}
  </div>;
}
