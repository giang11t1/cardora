"use client";

import { InvitationText } from "../InvitationText";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { visibleGiftRecipients, type GiftSettings } from "@/lib/wedding-gifts";
import { WeddingGiftRecipientCard } from "./WeddingGiftRecipientCard";
import { useInvitationLocale, T } from "@/components/i18n/LocaleProvider";
import { useWeddingAnimation } from "../animation/AnimationProvider";

export function WeddingGiftDialog({ settings, demo, preview = false, close, opener }: { settings: GiftSettings; demo: boolean; preview?: boolean; close: () => void; opener: RefObject<HTMLButtonElement | null> }) {
  const { t } = useInvitationLocale();
  const { slug } = useWeddingAnimation();
  const dialog = useRef<HTMLDialogElement>(null);
  const recipients = preview
    ? (["bride", "groom"] as const).filter((side) => settings.recipients[side].enabled)
    : visibleGiftRecipients(settings, demo);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const trigger = opener.current;
    const body = document.body;
    const root = document.documentElement;
    const scrollX = window.scrollX, scrollY = window.scrollY;
    const bodyOverflow = body.style.overflow, rootOverflow = root.style.overflow;
    const ancestors: { element: HTMLElement; overflow: string; top: number; left: number }[] = [];
    let frame: HTMLIFrameElement | null = null;
    let parentWindow: Window | null = null;
    try {
      const frameElement = window.frameElement;
      if (window.parent !== window && frameElement?.tagName.toLowerCase() === "iframe") {
        frame = frameElement as HTMLIFrameElement;
        parentWindow = window.parent;
        for (let node = frame.parentElement; node; node = node.parentElement) {
          const style = parentWindow.getComputedStyle(node);
          if (/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) {
            ancestors.push({ element: node, overflow: node.style.overflow, top: node.scrollTop, left: node.scrollLeft });
          }
        }
      }
    } catch {
      frame = null;
      parentWindow = null;
    }

    const updatePosition = () => {
      let left = 0, top = 0, width = window.innerWidth, height = window.innerHeight;
      if (frame && parentWindow) {
        const bounds = frame.getBoundingClientRect();
        const scaleX = bounds.width / window.innerWidth;
        const scaleY = bounds.height / window.innerHeight;
        if (scaleX > 0 && scaleY > 0) {
          let x1 = Math.max(bounds.left, 0), y1 = Math.max(bounds.top, 0);
          let x2 = Math.min(bounds.right, parentWindow.innerWidth), y2 = Math.min(bounds.bottom, parentWindow.innerHeight);
          for (const { element: ancestor } of ancestors) {
            const rect = ancestor.getBoundingClientRect();
            const sx = rect.width / ancestor.offsetWidth || 1, sy = rect.height / ancestor.offsetHeight || 1;
            const clipLeft = rect.left + ancestor.clientLeft * sx, clipTop = rect.top + ancestor.clientTop * sy;
            x1 = Math.max(x1, clipLeft); y1 = Math.max(y1, clipTop);
            x2 = Math.min(x2, clipLeft + ancestor.clientWidth * sx); y2 = Math.min(y2, clipTop + ancestor.clientHeight * sy);
          }
          left = (x1 - bounds.left) / scaleX; top = (y1 - bounds.top) / scaleY;
          width = Math.max(0, x2 - x1) / scaleX; height = Math.max(0, y2 - y1) / scaleY;
        }
      }
      element.style.setProperty("--gift-center-x", `${left + width / 2}px`);
      element.style.setProperty("--gift-center-y", `${top + height / 2}px`);
      element.style.setProperty("--gift-visible-width", `${width}px`);
      element.style.setProperty("--gift-visible-height", `${height}px`);
    };
    updatePosition();
    body.style.overflow = "hidden"; root.style.overflow = "hidden";
    for (const item of ancestors) item.element.style.overflow = "hidden";
    element.showModal();
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.visualViewport?.addEventListener("resize", updatePosition);
    parentWindow?.addEventListener("resize", updatePosition);
    parentWindow?.addEventListener("scroll", updatePosition, true);
    const observer = new ResizeObserver(updatePosition);
    if (frame) observer.observe(frame);
    for (const item of ancestors) observer.observe(item.element);
    const mutation = new MutationObserver(updatePosition);
    if (frame) mutation.observe(frame, { attributes: true, attributeFilter: ["style", "class"] });
    return () => {
      observer.disconnect(); mutation.disconnect();
      window.removeEventListener("resize", updatePosition);
      window.visualViewport?.removeEventListener("resize", updatePosition);
      parentWindow?.removeEventListener("resize", updatePosition);
      parentWindow?.removeEventListener("scroll", updatePosition, true);
      element.close();
      body.style.overflow = bodyOverflow; root.style.overflow = rootOverflow;
      for (const item of ancestors) {
        item.element.style.overflow = item.overflow;
        item.element.scrollTo(item.left, item.top);
      }
      window.scrollTo(scrollX, scrollY);
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [opener]);
  return createPortal(<dialog ref={dialog} data-template={slug} className={`wedding-gift-dialog gift-style-${settings.style}${settings.animation ? " gift-dialog-animated" : ""}`} aria-label={t("Hộp quà mừng cưới")}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== "Tab") return;
      const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}
    onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
    }}>
    <button className="gift-dialog-close" type="button" autoFocus aria-label={t("Đóng hộp quà")} onClick={close}><X size={21} /></button>
    <div className="gift-dialog-content">
    <header className="gift-dialog-header"><div><InvitationText as="h2" textId="gift.dialog-heading" binding="gift:heading">{settings.heading}</InvitationText><InvitationText as="p" textId="gift.dialog-description" binding="gift:description">{settings.description}</InvitationText></div></header>
    {demo && <InvitationText as="p" textId="gift.dialog-demo" className="gift-demo-notice">Bản trải nghiệm · Thông tin minh họa, không thanh toán.</InvitationText>}
    {preview && recipients.length === 0 && <p className="gift-demo-placeholder"><T text="Bật người nhận và thêm thông tin, ảnh QR để hoàn thiện hộp quà." /></p>}
    <div className="gift-recipient-grid">{recipients.map((side) => <WeddingGiftRecipientCard key={side} recipient={settings.recipients[side]} side={side} demo={demo} preview={preview} />)}</div>
    </div>
  </dialog>, document.body);
}
