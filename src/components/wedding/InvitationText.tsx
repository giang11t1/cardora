"use client";

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode } from "react";
import { animate } from "motion/react";
import { animationFrames, defaultAnimation } from "@/config/animation-presets";
import { textCss, type TextElement } from "@/lib/invitation-text";
import { useWeddingAnimation } from "./animation/AnimationProvider";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

const TextContext = createContext<{ elements: Record<string, TextElement>; editor: boolean }>({ elements: {}, editor: false });
export function InvitationTextProvider({ elements = {}, editor = false, children }: { elements?: Record<string, TextElement>; editor?: boolean; children: ReactNode }) {
  return <TextContext.Provider value={{ elements, editor }}>{children}</TextContext.Provider>;
}
type TextTag = "div" | "b" | "strong" | "span" | "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "time" | "figcaption" | "cite" | "small" | "dt" | "dd";

export function InvitationText({ as = "span", textId, binding, generated = false, children, style, ...props }: Pick<HTMLAttributes<HTMLElement>, "className" | "style" | "title" | "aria-label" | "aria-hidden" | "role"> & { as?: TextTag; textId: string; binding?: string; generated?: boolean; dateTime?: string; children?: ReactNode }) {
  const { elements, editor } = useContext(TextContext);
  const { t } = useInvitationLocale();
  const override = elements[textId];
  const ref = useRef<HTMLElement>(null);
  const animation = useWeddingAnimation();
  const config = override?.animation ?? { ...defaultAnimation, enabled: false };
  const { from, to } = animationFrames(config);
  const frames = JSON.stringify({ from, to });
  useEffect(() => {
    const node = ref.current;
    if (!node || !config.enabled) return;
    const parsed: ReturnType<typeof animationFrames> = JSON.parse(frames);
    const original = { transform: node.style.transform, clipPath: node.style.clipPath, opacity: node.style.opacity, filter: node.style.filter };
    const finalOpacity = override?.styles?.opacity ?? Number(node.ownerDocument.defaultView!.getComputedStyle(node).opacity);
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let controls: ReturnType<typeof animate> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      controls?.stop();
      if (!animation.active || animation.paused) return;
      const target = entry.isIntersecting || media.matches || editor ? parsed.to : parsed.from;
      controls = animate(node, { ...target, opacity: "opacity" in target && target.opacity === 1 ? finalOpacity : target.opacity }, { duration: media.matches || editor ? 0 : config.duration, delay: media.matches || editor ? 0 : config.delay, ease: config.easing });
    }, { threshold: 0.1 });
    observer.observe(["typewriter", "handwriting", "clip-reveal"].includes(config.preset) ? node.parentElement ?? node : node);
    const changed = () => { if (media.matches) { controls?.stop(); controls = animate(node, { ...parsed.to, opacity: finalOpacity }, { duration: 0 }); } };
    media.addEventListener("change", changed);
    return () => {
      controls?.stop(); observer.disconnect(); media.removeEventListener("change", changed);
      Object.assign(node.style, original);
    };
  }, [config.enabled, config.preset, frames, animation.active, animation.paused, animation.epoch, config.duration, config.delay, config.easing, override?.styles?.opacity, editor]);
  const projected = textCss(override?.styles);
  const typography = {
    "--text-font-size": override?.styles?.fontSize === undefined ? undefined : `${override.styles.fontSize}px`,
    "--text-font-family": projected.fontFamily,
    "--text-font-weight": projected.fontWeight,
    "--text-font-style": projected.fontStyle,
    "--text-line-height": projected.lineHeight,
  };
  const content = !binding && override?.content !== undefined ? override.content
    : !binding && !generated && typeof children === "string" ? t(children) : children;
  const [editingContent, setEditingContent] = useState<{ value: ReactNode } | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!editor || !node) return;
    // React must not replace the browser-owned text node and reset its caret during typing.
    const start = () => setEditingContent({ value: content });
    const finish = () => setEditingContent(null);
    node.addEventListener("hy-text-edit-start", start);
    node.addEventListener("hy-text-edit-end", finish);
    return () => {
      node.removeEventListener("hy-text-edit-start", start);
      node.removeEventListener("hy-text-edit-end", finish);
    };
  }, [editor, content]);
  const css: CSSProperties = { ...style, ...projected, ...typography, ...(typeof content === "string" && content.includes("\n") ? { whiteSpace: "pre-wrap" } : {}) };
  useEffect(() => {
    const node = ref.current;
    if (editor && node?.dataset.textSelected && !node.isContentEditable) node.ownerDocument.defaultView?.dispatchEvent(new Event("hy-text-refresh"));
  }, [editor, content, override]);
  const attributes = {
    ...props, ref: (node: HTMLElement | null) => { ref.current = node; }, style: css, "data-text-id": textId, "data-text-binding": binding,
    "data-text-generated": generated ? "true" : undefined,
    "data-text-editor": editor ? "true" : undefined,
    "data-text-font-size": projected.fontSize === undefined ? undefined : "true",
    "data-text-font-family": projected.fontFamily === undefined ? undefined : "true",
    "data-text-font-weight": projected.fontWeight === undefined ? undefined : "true",
    "data-text-font-style": projected.fontStyle === undefined ? undefined : "true",
    "data-text-line-height": projected.lineHeight === undefined ? undefined : "true",
  };
  const Tag: ElementType = as;
  return <Tag key={config.enabled ? "animated" : "static"} {...attributes}>{editingContent ? editingContent.value : content}</Tag>;
}
