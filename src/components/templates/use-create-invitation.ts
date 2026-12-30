"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { TemplateInfo } from "@/lib/catalog";
import { createWeddingDraft } from "@/lib/wedding-drafts";
import { themeHref } from "@/lib/template-themes";
import { defaultPresentation } from "@/lib/wedding-document";
import { primeInvitationMusic } from "../wedding/music/shared-playback";
import { defaultReunionContent, reunionDraftKey, reunionDraftSchema } from "@/lib/reunion-content";

export function useCreateInvitation(template: TemplateInfo, variant: string, onCreated?: () => void) {
  const router = useRouter();
  const creating = useRef(false);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");
  useEffect(() => { if (!busy) creating.current = false; }, [busy]);
  useLayoutEffect(() => () => { creating.current = false; }, []);
  const create = () => {
    if (creating.current) return;
    creating.current = true;
    setError("");
    try {
      if (template.slug === "the-reunion") {
        const id = crypto.randomUUID();
        localStorage.setItem(reunionDraftKey(id), JSON.stringify(reunionDraftSchema.parse({
          version: 1, id, templateSlug: template.slug, content: defaultReunionContent(), title: "Thiệp họp lớp", themeVariant: variant,
          music: defaultPresentation(template.slug).music,
        })));
        primeInvitationMusic(`invitation:${id}`, defaultPresentation(template.slug).music, `/editor/${id}`);
        startTransition(() => { router.push(`/editor/${id}`); onCreated?.(); });
        return;
      }
      const draft = createWeddingDraft(template, window.localStorage, undefined, undefined, variant);
      window.dispatchEvent(new Event("hy-studio-storage"));
      primeInvitationMusic(`invitation:${draft.id}`, draft.wedding.presentation?.music ?? defaultPresentation(template.slug).music, `/editor/${draft.id}`);
      startTransition(() => {
        router.push(themeHref(`/editor/${draft.id}`, variant));
        onCreated?.();
      });
    } catch {
      creating.current = false;
      setError("Không tạo được bản nháp. Bộ nhớ có thể đầy hoặc bị chặn. Kiểm tra quyền lưu trữ rồi thử lại.");
    }
  };
  return { create, busy, error };
}
