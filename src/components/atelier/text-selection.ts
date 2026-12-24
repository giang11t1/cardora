"use client";

import { useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { previewWorkspace } from "./continuous-preview";
import { textFonts, type CanvasSelection, type TextSelection, type TextStyle } from "@/lib/invitation-text";

const textSelector = "[data-text-id]";
const imageSelector = "[data-gallery-image-id], [data-invitation-image-id]";
const hex = (value: string) => {
  if (value === "transparent" || value === "rgba(0, 0, 0, 0)") return "transparent";
  const channels = value.match(/\d+/g);
  return channels?.length ? `#${channels.slice(0, 3).map((channel) => Number(channel).toString(16).padStart(2, "0")).join("")}` : "#000000";
};
export function effectiveTextStyles(node: HTMLElement): TextStyle {
  const css = node.ownerDocument.defaultView!.getComputedStyle(node);
  const decoration = [css.textDecorationLine.includes("underline") ? "underline" : "", css.textDecorationLine.includes("line-through") ? "line-through" : ""].filter(Boolean).join(" ") || "none";
  const shadow = css.textShadow.match(/rgba?\(([^)]+)\)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/);
  const fontFamily = (Object.keys(textFonts) as (keyof typeof textFonts)[]).find((key) => {
    const variable = textFonts[key].css.match(/var\(([^)]+)\)/)?.[1];
    return variable ? css.getPropertyValue(variable).trim() === css.fontFamily : !!textFonts[key].css && css.fontFamily === textFonts[key].css;
  }) ?? "original";
  return {
    fontFamily, fontSize: parseFloat(css.fontSize), fontWeight: parseInt(css.fontWeight) || 400,
    fontStyle: css.fontStyle === "italic" ? "italic" : "normal",
    textDecoration: decoration as TextStyle["textDecoration"],
    textTransform: ["uppercase", "lowercase", "capitalize"].includes(css.textTransform) ? css.textTransform as TextStyle["textTransform"] : "none",
    textAlign: ["left", "center", "right", "justify"].includes(css.textAlign) ? css.textAlign as TextStyle["textAlign"] : "left",
    color: hex(css.color), backgroundColor: hex(css.backgroundColor), opacity: Number(css.opacity),
    letterSpacing: parseFloat(css.letterSpacing) || 0, lineHeight: (parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.25) / parseFloat(css.fontSize),
    width: css.width, maxWidth: css.maxWidth, padding: css.padding, margin: css.margin,
    borderWidth: parseFloat(css.borderTopWidth), borderColor: hex(css.borderTopColor),
    borderStyle: ["solid", "dashed", "dotted", "double"].includes(css.borderTopStyle) ? css.borderTopStyle as TextStyle["borderStyle"] : "none",
    borderRadius: parseFloat(css.borderTopLeftRadius), rotation: parseFloat(css.rotate) || 0,
    ...(shadow ? { shadowColor: hex(`rgb(${shadow[1]})`), shadowX: Number(shadow[2]), shadowY: Number(shadow[3]), shadowBlur: Number(shadow[4]), shadowOpacity: Number(shadow[1].split(",")[3] ?? 1) } : {}),
  };
}

export function useTextSelection(frame: RefObject<HTMLIFrameElement | null>, selection: CanvasSelection, onSelect: (text: TextSelection | null) => TextSelection | null, onCommit: (id: string, binding: string | undefined, value: string) => boolean, onTyping: (value: string) => void, ready: boolean) {
  const callbacks = useRef({ onSelect, onCommit, onTyping });
  const selected = useRef(selection);
  useEffect(() => { callbacks.current = { onSelect, onCommit, onTyping }; }, [onSelect, onCommit, onTyping]);
  useEffect(() => {
    selected.current = selection;
    frame.current?.contentWindow?.dispatchEvent(new Event("hy-text-selection"));
  }, [selection, frame]);
  useEffect(() => {
    const iframe = frame.current;
    if (!ready || !iframe) return;
    let cleanup = () => {};
    const attach = () => {
      cleanup();
      const doc = iframe.contentDocument, win = iframe.contentWindow;
      if (!doc || !win) return;
      const style = doc.createElement("style");
      style.textContent = `${textSelector} { cursor: text !important; } ${textSelector}:hover { outline: 1px solid #3184ed; outline-offset: 2px; }
        [data-text-selected=true] { outline: 2px solid #3184ed !important; outline-offset: 2px; }
        [data-text-id][contenteditable] { white-space: pre-wrap; user-select: text !important; pointer-events: auto !important; }
        [data-text-id]:not(figcaption):empty::after { content: "Văn bản"; opacity: .45; }
        .eternity-invitation [data-text-id] { pointer-events: auto; }
        #editor-text-handles { position: fixed; border: 1px solid #3184ed; pointer-events: none; z-index: 2147483646; }
        #editor-text-handles i { position: absolute; width: 7px; height: 7px; border: 1px solid #3184ed; background: white; }
        #editor-text-handles i:nth-child(1) { top: -4px; left: -4px; } #editor-text-handles i:nth-child(2) { top: -4px; right: -4px; }
        #editor-text-handles i:nth-child(3) { bottom: -4px; left: -4px; } #editor-text-handles i:nth-child(4) { bottom: -4px; right: -4px; }`;
      doc.head.append(style);
      const handles = doc.createElement("div");
      handles.id = "editor-text-handles";
      handles.append(...Array.from({ length: 4 }, () => doc.createElement("i")));
      doc.body.append(handles);
      let editing: { node: HTMLElement; original: string; nodes: Node[]; binding?: string; canceled: boolean } | null = null;
      let composing = false;
      const target = () => Array.from(doc.querySelectorAll<HTMLElement>(textSelector)).find((node) => selected.current?.kind === "text" && node.dataset.textId === selected.current.id);
      const position = () => {
        doc.querySelectorAll<HTMLElement>("[data-text-selected]").forEach((node) => { if (node !== target()) delete node.dataset.textSelected; });
        const node = target();
        if (!node) { handles.hidden = true; return; }
        node.dataset.textSelected = "true";
        const rect = node.getBoundingClientRect();
        const workspace = previewWorkspace(iframe);
        const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
        const top = workspace ? Math.max(0, (workspace.getBoundingClientRect().top - iframe.getBoundingClientRect().top) / scale) : 0;
        const height = workspace ? workspace.clientHeight / scale : win.innerHeight;
        handles.hidden = rect.bottom < top || rect.top > top + height;
        const container = node.closest("dialog[open]") ?? doc.body;
        if (handles.parentElement !== container) container.append(handles);
        Object.assign(handles.style, { top: `${rect.top - 2}px`, left: `${rect.left - 2}px`, width: `${rect.width + 4}px`, height: `${rect.height + 4}px` });
      };
      const finish = () => {
        if (!editing) return;
        const current = editing;
        editing = null;
        const value = current.node.innerText.replace(/\r/g, "").trimEnd();
        current.node.removeAttribute("contenteditable");
        if ((current.binding === "brideName" || current.binding === "groomName" || current.binding === "headline")
          && current.nodes.length === 1 && current.nodes[0].nodeType === Node.TEXT_NODE) {
          current.nodes[0].textContent = current.canceled ? current.original : value;
        }
        current.node.replaceChildren(...current.nodes);
        if (current.canceled && (current.binding === "brideName" || current.binding === "groomName" || current.binding === "headline")) {
          callbacks.current.onCommit(current.node.dataset.textId!, current.binding, current.original);
        }
        if (current.canceled || !callbacks.current.onCommit(current.node.dataset.textId!, current.binding, value)) {
          callbacks.current.onTyping(current.original);
        }
        current.node.dispatchEvent(new Event("hy-text-edit-end"));
        position();
      };
      const pick = (node: HTMLElement) => {
        const content = node.innerText;
        const text: TextSelection = { kind: "text", id: node.dataset.textId!, binding: node.dataset.textBinding, content, value: content, styles: effectiveTextStyles(node), generated: node.dataset.textGenerated === "true", fontFamilyCss: win.getComputedStyle(node).fontFamily };
        selected.current = callbacks.current.onSelect(text);
        position();
      };
      const click = (event: MouseEvent) => {
        const element = event.target instanceof doc.defaultView!.Element ? event.target as Element : null;
        const node = element?.closest<HTMLElement>(textSelector);
        if (node) {
          if (editing?.node === node) return;
          event.preventDefault(); event.stopImmediatePropagation();
          if (editing?.node !== node) { finish(); pick(node); }
        } else if (!element?.closest(`${imageSelector}, #editor-image-toolbar`)) {
          finish();
          selected.current = null;
          callbacks.current.onSelect(null);
          position();
        }
      };
      const double = (event: MouseEvent) => {
        const node = event.target instanceof doc.defaultView!.Element ? (event.target as Element).closest<HTMLElement>(textSelector) : null;
        if (!node || editing?.node === node) return;
        event.preventDefault(); event.stopImmediatePropagation();
        finish(); pick(node);
        if (selected.current?.kind === "text" && (selected.current.generated || selected.current.binding?.endsWith(":family"))) {
          return;
        }
        editing = { node, original: node.innerText, nodes: Array.from(node.childNodes), binding: node.dataset.textBinding, canceled: false };
        flushSync(() => node.dispatchEvent(new Event("hy-text-edit-start")));
        node.replaceChildren(doc.createTextNode(editing.original));
        node.contentEditable = "plaintext-only";
        node.focus({ preventScroll: true });
        const range = doc.createRange();
        range.selectNodeContents(node);
        const caret = win.getSelection();
        caret?.removeAllRanges(); caret?.addRange(range);
      };
      const input = () => {
        if (editing && !composing) {
          const value = editing.node.innerText;
          if (editing.binding === "brideName" || editing.binding === "groomName" || editing.binding === "headline") {
            callbacks.current.onCommit(editing.node.dataset.textId!, editing.binding, value);
          }
          callbacks.current.onTyping(value);
        }
        position();
      };
      const key = (event: KeyboardEvent) => {
        if (!editing || composing || event.isComposing) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); editing.canceled = true; editing.node.blur(); finish(); }
        else if (event.key === "Enter" && (event.ctrlKey || event.metaKey || editing.binding === "brideName" || editing.binding === "groomName" || editing.node.dataset.textGenerated === "true")) {
          event.preventDefault(); editing.node.blur(); finish();
        }
      };
      const blur = (event: FocusEvent) => { if (event.target === editing?.node && !composing) finish(); };
      const startComposition = () => { composing = true; };
      const endComposition = () => { composing = false; input(); if (editing && doc.activeElement !== editing.node) finish(); };
      const observer = new MutationObserver(position);
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      doc.addEventListener("click", click, true); doc.addEventListener("dblclick", double, true);
      doc.addEventListener("input", input, true); doc.addEventListener("keydown", key, true); doc.addEventListener("blur", blur, true);
      doc.addEventListener("compositionstart", startComposition, true); doc.addEventListener("compositionend", endComposition, true);
      win.addEventListener("hy-text-selection", position); win.addEventListener("hy-editor-scroll", position); win.addEventListener("resize", position);
      const refresh = () => { const node = target(); if (node) pick(node); };
      win.addEventListener("hy-text-refresh", refresh);
      position();
      cleanup = () => {
        if (editing) { editing.canceled = true; finish(); }
        observer.disconnect(); style.remove(); handles.remove();
        doc.removeEventListener("click", click, true); doc.removeEventListener("dblclick", double, true);
        doc.removeEventListener("input", input, true); doc.removeEventListener("keydown", key, true); doc.removeEventListener("blur", blur, true);
        doc.removeEventListener("compositionstart", startComposition, true); doc.removeEventListener("compositionend", endComposition, true);
        win.removeEventListener("hy-text-selection", position); win.removeEventListener("hy-editor-scroll", position); win.removeEventListener("resize", position);
        win.removeEventListener("hy-text-refresh", refresh);
      };
    };
    iframe.addEventListener("load", attach);
    if (iframe.contentDocument?.readyState === "complete") attach();
    return () => { iframe.removeEventListener("load", attach); cleanup(); };
  }, [frame, ready]);
}
