"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { TemplateInfo } from "@/lib/catalog";
import type { WeddingDraft } from "@/lib/demo-store";
import { demoReturnUrl } from "@/lib/demo-navigation";
import { publishingValidationError } from "@/lib/publishing-validation";
import { PublishingDialog } from "../atelier/publishing-dialog";
import { themeHref } from "@/lib/template-themes";
import { publishLoginUrl, publishSession } from "@/lib/publish-auth";
import { useRouter } from "next/navigation";
import { safeAuthRedirect } from "@/lib/supabase/redirect";

export function DemoHeader({ template, storageId, returnTo, draft, errors, projectName, themeVariant, saveDraft }: {
  template: TemplateInfo; storageId?: string; returnTo?: string | null;
  draft: WeddingDraft; errors: readonly string[]; projectName: string; themeVariant?: string;
  saveDraft: () => boolean;
}) {
  const [publishing, setPublishing] = useState(false);
  const router = useRouter();
  const checking = useRef(false);
  const [notice, setNotice] = useState("");
  const scrollPosition = useRef(0);
  const pendingScrollPosition = useRef<number | null>(null);
  const editor = themeHref(`/editor/${storageId ?? template.slug}`, themeVariant);
  const openPublish = () => {
    const error = publishingValidationError(draft, errors, projectName);
    setNotice(error);
    if (!error) {
      scrollPosition.current = pendingScrollPosition.current ?? window.scrollY;
      pendingScrollPosition.current = null;
      setPublishing(true);
    }
  };
  const requestPublish = async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const session = await publishSession();
      if (session === "error") {
        setNotice("Không kiểm tra được tài khoản. Hãy thử lại.");
      } else if (session === "guest") {
        if (errors.some(Boolean) || !saveDraft()) { setNotice("Không lưu được bản nháp trên thiết bị. Hãy kiểm tra lại."); return; }
        const fallback = themeHref(`/editor/${storageId ?? template.slug}`, themeVariant);
        let destination = fallback;
        const publishReturn = new URLSearchParams(window.location.search).get("publishReturn") ?? returnTo;
        if (publishReturn) {
          const candidate = new URL(safeAuthRedirect(publishReturn), window.location.origin);
          if (candidate.origin === window.location.origin && (candidate.pathname === `/editor/${storageId ?? template.slug}` || (storageId && /^\/editor\/cloud\/[a-f0-9-]+$/i.test(candidate.pathname) && candidate.searchParams.get("localDraft") === storageId))) {
            destination = `${candidate.pathname}${candidate.search}${candidate.hash}`;
          }
        }
        router.push(publishLoginUrl(destination));
      } else {
        openPublish();
      }
    } finally { checking.current = false; }
  };
  const restoreScroll = () => {
    window.scrollTo({ top: scrollPosition.current, behavior: "instant" });
    requestAnimationFrame(() => window.scrollTo({ top: scrollPosition.current, behavior: "instant" }));
    window.setTimeout(() => window.scrollTo({ top: scrollPosition.current, behavior: "instant" }), 0);
    window.setTimeout(() => window.scrollTo({ top: scrollPosition.current, behavior: "instant" }), 50);
    window.dispatchEvent(new Event("hy-demo-scroll-restored"));
  };
  useEffect(() => {
    if (publishing) restoreScroll();
  }, [publishing]);
  return <>
    <header className="demo-toolbar">
      <Link className="demo-back" href={themeHref(demoReturnUrl(returnTo, template.slug, storageId), themeVariant)}><ArrowLeft size={18} /><span>Quay lại</span></Link>
      <div className="demo-title"><strong>{template.name}</strong><span>Bản xem trước</span></div>
      <div className="demo-header-actions"><Link className="button button-outline" href={editor}>Chỉnh sửa</Link><button className="button demo-publish-button" type="button" onPointerDown={() => { pendingScrollPosition.current = window.scrollY; }} onClick={() => void requestPublish()}>Xuất bản</button></div>
    </header>
    {notice && <p className="demo-publishing-error form-error" role="alert">{notice}</p>}
    {publishing && <PublishingDialog onCheckout={undefined} onClose={() => { restoreScroll(); setPublishing(false); }} />}
  </>;
}
