"use client";

import { useState } from "react";
import { draftSchema, type WeddingDraft } from "@/lib/demo-store";
import { bindingValue, editTextBinding, textElementSchema, type TextSelection, type TextStyle } from "@/lib/invitation-text";
import { projectWeddingData, resolveWeddingDocument, weddingPresentationSchema, type ResolvedWeddingDocument, type WeddingPresentation } from "@/lib/wedding-document";
import type { WeddingData } from "@/lib/wedding";
import type { TemplateSlug } from "@/lib/catalog";
import { applyDraft } from "@/lib/draft";
import type { AnimationSettings } from "@/config/animation-presets";

type Store<T> = { value: T; error: string; readError: string; save: (value: T) => boolean };
type Change = { kind: "draft"; before: WeddingDraft; after: WeddingDraft } | { kind: "document"; before: WeddingPresentation; after: WeddingPresentation };
type Entry = { change: Change; group: string; time: number };

export function useInvitationTextEditor({ draft, document, resolved, selection, select, defaults, templateSlug }: {
  draft: Store<WeddingDraft>; document: Store<WeddingPresentation>; resolved: ResolvedWeddingDocument;
  templateSlug: TemplateSlug;
  selection: TextSelection | null; select: (selection: TextSelection | null) => void;
  defaults: { draft: WeddingDraft; document: ResolvedWeddingDocument; data: WeddingData };
}) {
  const [error, setError] = useState("");
  const [history, setHistory] = useState<{ undo: Entry[]; redo: Entry[] }>({ undo: [], redo: [] });
  const readyForContent = () => {
    if (!window.document.querySelector('.editor-form[data-dirty="true"]')) return true;
    setError("Hãy lưu thông tin đang sửa trong bảng cá nhân hóa trước khi chỉnh văn bản trên thiệp.");
    return false;
  };
  const record = (change: Change, group: string) => {
    const time = Date.now();
    setHistory((current) => {
      const last = current.undo.at(-1);
      if (last?.group === group && last.change.kind === change.kind && time - last.time < 900) {
        const merged = change.kind === "draft" && last.change.kind === "draft" ? { ...change, before: last.change.before } : change.kind === "document" && last.change.kind === "document" ? { ...change, before: last.change.before } : change;
        return { undo: [...current.undo.slice(0, -1), { change: merged, group, time }], redo: [] };
      }
      return { undo: [...current.undo.slice(-49), { change, group, time }], redo: [] };
    });
  };
  const saveDocument = (next: WeddingPresentation, group: string) => {
    const parsed = weddingPresentationSchema.safeParse(next);
    if (document.readError || !parsed.success || !document.save(parsed.data)) { setError("Không lưu được văn bản. Kiểm tra giá trị và bộ nhớ trình duyệt."); return false; }
    if (JSON.stringify(parsed.data) !== JSON.stringify(document.value)) record({ kind: "document", before: document.value, after: parsed.data }, group);
    setError("");
    return true;
  };
  const commit = (id: string, binding: string | undefined, value: string) => {
    if (!readyForContent()) return false;
    if (binding) {
      const next = editTextBinding(binding, value, draft.value, document.value, resolved);
      if (next.draft) {
        const parsed = draftSchema.safeParse(next.draft);
        if (draft.readError || !parsed.success || !draft.save(parsed.data)) { setError("Nội dung chưa hợp lệ hoặc chưa lưu được. Tên cần 1–60 ký tự; lời mở đầu tối đa 160 ký tự."); return false; }
        if (JSON.stringify(parsed.data) !== JSON.stringify(draft.value)) record({ kind: "draft", before: draft.value, after: parsed.data }, `${id}:content`);
        setError("");
      } else if (next.document && !saveDocument(next.document, `${id}:content`)) return false;
    } else {
      const current = document.value.textElements?.[id] ?? {};
      const next = { ...current, content: value };
      if (!textElementSchema.safeParse(next).success) { setError("Văn bản tối đa 3.000 ký tự."); return false; }
      if (!saveDocument({ ...document.value, textElements: { ...document.value.textElements, [id]: next } }, `${id}:content`)) return false;
    }
    if (selection?.id === id) select({ ...selection, value, content: value });
    return true;
  };
  const content = (value: string) => {
    if (!selection) return;
    select({ ...selection, value });
    commit(selection.id, selection.binding, value);
  };
  const style = (patch: Partial<TextStyle>, group: string) => {
    if (!selection) return;
    const current = document.value.textElements?.[selection.id] ?? {};
    const shadow = group.startsWith("shadow") ? {
      shadowColor: selection.styles.shadowColor, shadowX: selection.styles.shadowX, shadowY: selection.styles.shadowY,
      shadowBlur: selection.styles.shadowBlur, shadowOpacity: selection.styles.shadowOpacity,
    } : {};
    const entry = { ...current, styles: { ...shadow, ...current.styles, ...patch } };
    if (!textElementSchema.safeParse(entry).success) { setError("Giá trị kiểu chữ không hợp lệ. Dùng màu HEX và đơn vị px, %, em hoặc rem."); return; }
    saveDocument({ ...document.value, textElements: { ...document.value.textElements, [selection.id]: entry } }, `${selection.id}:${group}`);
  };
  const animation = (value: AnimationSettings) => {
    if (!selection) return;
    const current = document.value.textElements?.[selection.id] ?? {};
    saveDocument({ ...document.value, textElements: { ...document.value.textElements, [selection.id]: { ...current, animation: value } } }, `${selection.id}:animation`);
  };
  const reset = (resetContent: boolean) => {
    if (!selection) return;
    if (resetContent && !readyForContent()) return;
    const current = document.value.textElements?.[selection.id] ?? {};
    let nextDocument = document.value;
    if (resetContent && selection.binding) {
      const original = bindingValue(selection.binding, defaults.draft, defaults.document, defaults.data);
      if (original !== undefined) {
        const next = editTextBinding(selection.binding, original, draft.value, nextDocument, resolved);
        if (next.draft && !commit(selection.id, selection.binding, original)) return;
        if (next.document) nextDocument = next.document;
      }
    }
    const elements = { ...document.value.textElements };
    if (resetContent || current.content === undefined) delete elements[selection.id];
    else elements[selection.id] = { content: current.content };
    saveDocument({ ...nextDocument, textElements: elements }, `${selection.id}:reset`);
  };
  const moveHistory = (direction: "undo" | "redo") => {
    const entry = history[direction].at(-1);
    if (!entry) return;
    if (!readyForContent()) return;
    const change = entry.change;
    const store = change.kind === "draft" ? draft : document;
    if (store.readError) { setError(store.readError); return; }
    const expected = direction === "undo" ? change.after : change.before;
    if (JSON.stringify(store.value) !== JSON.stringify(expected)) { setError("Thiệp đã đổi từ công cụ khác. Không áp dụng lịch sử cũ để tránh ghi đè."); return; }
    const saved = change.kind === "draft" ? draft.save(direction === "undo" ? change.before : change.after) : document.save(direction === "undo" ? change.before : change.after);
    if (!saved) { setError("Không lưu được thao tác lịch sử. Kiểm tra bộ nhớ trình duyệt."); return; }
    if (selection) {
      const nextDraft = change.kind === "draft" ? direction === "undo" ? change.before : change.after : draft.value;
      const nextDocument = change.kind === "document" ? direction === "undo" ? change.before : change.after : document.value;
      const legacy = applyDraft(defaults.data, nextDraft);
      const nextResolved = resolveWeddingDocument(legacy, nextDocument, templateSlug);
      const value = bindingValue(selection.binding, nextDraft, nextResolved, projectWeddingData(legacy, nextResolved)) ?? nextDocument.textElements?.[selection.id]?.content ?? selection.content;
      select({ ...selection, value });
    }
    setHistory((current) => direction === "undo" ? { undo: current.undo.slice(0, -1), redo: [...current.redo, entry] } : { undo: [...current.undo, entry], redo: current.redo.slice(0, -1) });
    setError("");
  };
  return { error, commit, content, style, animation, reset, undo: () => moveHistory("undo"), redo: () => moveHistory("redo"), canUndo: history.undo.length > 0, canRedo: history.redo.length > 0 };
}
