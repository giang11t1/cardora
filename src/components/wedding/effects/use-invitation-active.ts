"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";
import { musicRouteEligible } from "../music/playback";

export function useInvitationActive() {
  const owner = useRef<{ path: string; draft: string | null } | null>(null);
  const snapshot = useCallback(() => {
    const url = new URL(window.location.href);
    const draft = url.searchParams.get("draft");
    const slug = url.pathname.split("/").pop();
    owner.current ??= {
      path: window === window.top ? url.pathname
        : url.searchParams.get("editorPreview") === "true" ? `/editor/${draft ?? slug}` : `/templates/${slug}`,
      draft,
    };
    const host = window.top!;
    const frame = window.frameElement;
    const modal = host.document.querySelector(".live-preview-modal[open]");
    const quickPreview = !!frame?.isConnected && !!modal?.contains(frame) && ["/", "/templates"].includes(host.location.pathname)
      && Array.from((function* () { for (let node: Element | null = frame; node; node = node.parentElement) yield node; })())
        .every((node) => !node.hasAttribute("hidden") && host.getComputedStyle(node).display !== "none" && host.getComputedStyle(node).visibility !== "hidden");
    return !document.hidden && !host.document.hidden && (quickPreview || musicRouteEligible(owner.current.path, owner.current.draft))
      && !document.querySelector("dialog[open]:not(.wish-compose):not(.live-preview-modal)")
      && !host.document.querySelector("dialog[open]:not(.wish-compose):not(.live-preview-modal)");
  }, []);
  const subscribe = useCallback((update: () => void) => {
    const host = window.top!;
    const frame = window.frameElement as HTMLIFrameElement | null;
    const notify = () => {
      if (frame && (!frame.isConnected || frame.contentDocument !== document)) dispose();
      else update();
    };
    const observer = new MutationObserver(notify);
    const ancestors = new MutationObserver(notify);
    observer.observe(host.document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    for (let node = window.frameElement; node; node = node.parentElement) {
      ancestors.observe(node, { attributes: true, attributeFilter: ["hidden", "style", "class"] });
    }
    if (host !== window) observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    host.addEventListener("hy-invitation-route-change", notify);
    host.addEventListener("popstate", notify);
    host.document.addEventListener("visibilitychange", notify);
    if (host !== window) document.addEventListener("visibilitychange", notify);
    const pageHide = (event: PageTransitionEvent) => { if (!event.persisted) dispose(); };
    window.addEventListener("pageshow", notify);
    const dispose = () => {
      observer.disconnect();
      ancestors.disconnect();
      host.removeEventListener("hy-invitation-route-change", notify);
      host.removeEventListener("popstate", notify);
      host.document.removeEventListener("visibilitychange", notify);
      if (host !== window) document.removeEventListener("visibilitychange", notify);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("pageshow", notify);
    };
    window.addEventListener("pagehide", pageHide);
    return dispose;
  }, []);
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
