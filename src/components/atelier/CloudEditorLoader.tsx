"use client";


import { T } from "@/components/i18n/LocaleProvider";
import { useEffect, useState } from "react";
import { getTemplate } from "@/lib/catalog";
import { draftRecordKey, isDraftId, nullableWeddingDraftSchema } from "@/lib/wedding-drafts";
import { invitationImageKey } from "@/lib/invitation-images";
import { presentationKey } from "@/lib/wedding-document";
import { canonicalJson, cloudRowSchema } from "@/lib/cloud-invitation";
import type { z } from "zod";
import { EditorWorkspace } from "./workspace";
import { categoryAwareCloudRowSchema } from "@/lib/cloud-invitation";
import { ReunionWorkspace } from "@/components/reunion/ReunionWorkspace";

export function CloudEditorLoader({ raw }: { raw: unknown }) {
  const reunion = categoryAwareCloudRowSchema.safeParse(raw);
  if (reunion.success && reunion.data.template_id === "the-reunion") {
    if (!getTemplate("the-reunion")) return <main className="route-state"><p role="alert">Mẫu thiệp chưa khả dụng.</p></main>;
    return <ReunionWorkspace row={reunion.data} />;
  }
  const parsed = cloudRowSchema.safeParse(raw);
  if (!parsed.success) return <main className="route-state"><p role="alert"><T text={"Dữ liệu thiệp không hợp lệ hoặc chưa được hỗ trợ."} /></p></main>;
  return <CloudEditorWorkspace row={parsed.data} />;
}

function CloudEditorWorkspace({ row }: { row: z.infer<typeof cloudRowSchema> }) {
  const [workspace, setWorkspace] = useState<{ id: string; wedding?: z.infer<typeof cloudRowSchema>["content"]["wedding"]; error?: string } | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
    try {
      const params = new URL(window.location.href).searchParams;
      const localId = params.get("publish") === "1" ? params.get("localDraft") : null;
      if (localId) {
        if (!isDraftId(localId)) throw new Error("Không thể khôi phục bản nháp trên thiết bị.");
        const recovery = JSON.parse(localStorage.getItem(`hy:cloud-recovery:${localId}`) ?? "null");
        const record = nullableWeddingDraftSchema.safeParse(JSON.parse(localStorage.getItem(draftRecordKey(localId)) ?? "null"));
        if (!recovery || recovery.id !== row.id || recovery.ownerId !== row.owner_id || recovery.updatedAt !== row.updated_at || !record.success || !record.data || record.data.id !== localId || record.data.templateSlug !== row.template_id) {
          throw new Error("Không thể khôi phục bản nháp vì thiệp hoặc tài khoản đã thay đổi. Bản nháp vẫn được giữ trên thiết bị.");
        }
        setWorkspace({ id: localId, wedding: record.data.wedding });
        return;
      }
      const id = crypto.randomUUID();
      const wedding = { ...row.content.wedding, id };
      const entries: [string, unknown][] = [
        [draftRecordKey(id), { version: 1, id, templateSlug: row.template_id, createdAt: new Date().toISOString(), wedding }],
        [`hy:draft:${id}`, row.content.draft],
        [`hy:artwork:${id}:v1`, row.content.artwork],
        [invitationImageKey(id), row.content.images],
        [presentationKey(id), row.theme_configuration],
        [`hy:project-name:${id}:v1`, row.title],
      ];
      for (const [key, value] of entries) localStorage.setItem(key, JSON.stringify(value));
      window.dispatchEvent(new Event("hy-studio-storage"));
      setWorkspace({ id });
    } catch (error) {
      setWorkspace({ id: "", error: error instanceof Error ? error.message : "Không thể mở bản sao trên thiết bị. Hãy kiểm tra bộ nhớ trình duyệt." });
    }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [row]);
  const template = getTemplate(row.template_id);
  if (!workspace) return <main className="route-state" role="status"><T text={"Đang mở thiệp…"} /></main>;
  if (workspace.error || !template) return <main className="route-state"><p role="alert">{workspace.error || "Mẫu thiệp không còn khả dụng."}</p></main>;
  return <EditorWorkspace key={workspace.id} template={template} initialWedding={workspace.wedding ?? { ...row.content.wedding, id: workspace.id }} storageId={workspace.id} cloud={{ id: row.id, ownerId: row.owner_id, updatedAt: row.updated_at, draftRevision: row.draft_revision,
    editorRevision: workspace.wedding ? undefined : canonicalJson([row.template_id, row.title, row.content.draft, row.content.artwork, row.theme_configuration, row.content.images]) }} />;
}
