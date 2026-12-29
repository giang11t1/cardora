"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { browserSupabase } from "@/lib/supabase/browser";
import { canonicalJson, type CloudIdentity, type CategoryAwareCloudRow } from "@/lib/cloud-invitation";
import { defaultReunionContent, reunionContentSchema, reunionDraftKey, reunionDraftSchema, type ReunionContent } from "@/lib/reunion-content";
import { defaultPresentation } from "@/lib/wedding-document";
import { updateInvitationDraft } from "@/lib/invitation-save";
import { localImageRepository } from "@/lib/wedding-images";
import { galleryImageSchema } from "@/lib/wedding-modules";
import { IMAGE_ACCEPT } from "@/lib/image-upload-policy";
import { uploadInvitationImage } from "@/lib/image-storage-upload";
import { beginPublicationCheckout, type CheckoutStage } from "@/lib/payment-checkout-browser";
import type { PaymentPlanKey } from "@/lib/payment-plans";
import { PublishingDialog } from "@/components/atelier/publishing-dialog";
import { invalidateInvitationDashboard } from "@/lib/invitation-dashboard-cache";
import { extractInvitationRequirements } from "@/lib/invitation-requirements";
import { ReunionContentEditor } from "./ReunionContentEditor";
import { usePanelViewport } from "@/components/atelier/use-panel-viewport";
import { MinimumPlanIndicator } from "@/components/atelier/MinimumPlanIndicator";

const publicationSchema = z.object({
  id: z.string().uuid(), slug: z.string(), updated_at: z.string(), legacy: z.boolean(), status: z.string(),
});
const subscribeHydration = () => () => {};

export function ReunionWorkspace({ id: localId, row }: { id?: string; row?: CategoryAwareCloudRow }) {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  if (!hydrated) return <main className="route-state" role="status">Đang mở thiệp họp lớp…</main>;
  return <LoadedReunionWorkspace id={localId} row={row} />;
}

function LoadedReunionWorkspace({ id: localId, row }: { id?: string; row?: CategoryAwareCloudRow }) {
  const [id] = useState(() => localId ?? crypto.randomUUID());
  const [loaded] = useState(() => {
    try {
      if (row) {
        if (!("reunion" in row.content)) throw new Error("Nội dung thiệp không phù hợp.");
        return { content: row.content.reunion, title: row.title, themeVariant: row.theme_configuration.themeVariant ?? "original", error: "" };
      }
      const raw = localStorage.getItem(reunionDraftKey(id));
      if (raw) return { ...reunionDraftSchema.parse(JSON.parse(raw)), error: "" };
      return { content: defaultReunionContent(), title: "Thiệp họp lớp", themeVariant: "original", error: "" };
    } catch { return { content: null, title: "", themeVariant: "original", error: "Không mở được bản nháp họp lớp. Hãy kiểm tra bộ nhớ hoặc mở bản tài khoản." }; }
  });
  const [content, setContent] = useState(loaded.content ?? defaultReunionContent());
  const [title, setTitle] = useState(loaded.title);
  const [themeVariant, setThemeVariant] = useState(loaded.themeVariant);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishingPlan, setPublishingPlan] = useState<PaymentPlanKey | undefined>();
  const [publications, setPublications] = useState<z.infer<typeof publicationSchema>[]>([]);
  const identity = useRef<CloudIdentity | undefined>(row ? { id: row.id, ownerId: row.owner_id, updatedAt: row.updated_at, draftRevision: row.draft_revision } : undefined);
  const [cloudId, setCloudId] = useState(row?.id);
  const inFlight = useRef(false);
  const editRevision = useRef("");
  useEffect(() => { editRevision.current = canonicalJson([content, title, themeVariant]); }, [content, title, themeVariant]);
  const form = useRef<HTMLDivElement>(null);
  usePanelViewport(form, !!loaded.content);
  const frame = useRef<HTMLIFrameElement>(null);
  const theme = { ...defaultPresentation("the-reunion"), themeVariant };
  const requirements = extractInvitationRequirements({ template_id: "the-reunion", content: { reunion: content }, theme_configuration: theme });
  const preview = useCallback(() => frame.current?.contentWindow?.postMessage({
    channel: "cardora:reunion-preview", draft: id, content, themeVariant,
  }, window.location.origin), [id, content, themeVariant]);
  useEffect(() => {
    const ready = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow
        && event.data?.channel === "cardora:reunion-preview-ready" && event.data.draft === id) preview();
    };
    window.addEventListener("message", ready);
    preview();
    return () => window.removeEventListener("message", ready);
  }, [id, preview]);
  const loadPublications = useCallback(async () => {
    if (!identity.current) return;
    const response = await fetch(`/api/invitations/${identity.current.id}/publications`, { cache: "no-store" });
    if (!response.ok) throw new Error("Không tải được danh sách xuất bản.");
    const result = z.object({ publications: z.array(publicationSchema) }).parse(await response.json());
    setPublications(result.publications.filter((item) => !item.legacy && item.status === "published"));
  }, []);
  useEffect(() => {
    if (row) void loadPublications().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : "Không tải được xuất bản."));
  }, [row, loadPublications]);
  const save = async (next: ReunionContent) => {
    if (inFlight.current) throw new Error("Đang lưu thiệp. Hãy đợi hoàn tất.");
    inFlight.current = true; setBusy(true); setError("");
    try {
      const saved = reunionDraftSchema.parse({ version: 1, id, templateSlug: "the-reunion", content: next, title, themeVariant });
      localStorage.setItem(reunionDraftKey(id), JSON.stringify(saved));
      setContent(saved.content);
      const client = browserSupabase();
      if (!client) throw new Error("Dịch vụ tài khoản chưa được cấu hình.");
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (!user) {
        if (authError && authError.name !== "AuthSessionMissingError") throw new Error("Không kiểm tra được tài khoản.");
        setNotice("Đã lưu trên thiết bị."); return;
      }
      if (identity.current && identity.current.ownerId !== user.id) throw new Error("Tài khoản không có quyền lưu thiệp này.");
      const mappingKey = `hy:cloud-invitation:${user.id}:${id}`;
      if (!identity.current) {
        const raw = localStorage.getItem(mappingKey);
        if (raw) {
          const mapped = z.object({ id: z.string().uuid(), ownerId: z.literal(user.id), updatedAt: z.string(), draftRevision: z.string().optional() }).parse(JSON.parse(raw));
          identity.current = mapped;
        }
      }
      const record = { template_id: "the-reunion", title: saved.title, content: { version: 1, reunion: saved.content },
        theme_configuration: theme, explicitly_saved: true };
      const result = identity.current ? await updateInvitationDraft(client, identity.current, record) : await (async () => {
        const inserted = await client.from("invitations").insert({ ...record, id, owner_id: user.id, local_draft_id: id })
          .select("id,updated_at,draft_revision").single();
        if (inserted.error || !inserted.data) throw new Error("Không lưu được thiệp vào tài khoản.", { cause: inserted.error });
        return inserted.data;
      })();
      identity.current = { id: result.id, ownerId: user.id, updatedAt: result.updated_at, draftRevision: result.draft_revision };
      setCloudId(result.id);
      localStorage.setItem(mappingKey, JSON.stringify(identity.current));
      invalidateInvitationDashboard(user.id);
      setNotice("Đã lưu vào tài khoản.");
    } finally { inFlight.current = false; setBusy(false); }
  };
  const assets = async () => {
    const client = browserSupabase(), owner = identity.current;
    if (!client || !owner) throw new Error("Hãy đăng nhập và lưu thiệp trước.");
    const map: Record<string, string> = {};
    const ids = new Set([content.cover?.src, ...content.gallery.map((image) => image.src)].filter((src): src is string => !!src?.startsWith("local-image:")));
    const available = new Set(await localImageRepository.list());
    for (const asset of ids) {
      if (available.has(asset)) map[asset] = await uploadInvitationImage(client, owner.ownerId, owner.id, asset, await localImageRepository.read(asset));
      else {
        const stored = await client.from("invitation_asset_identities").select("object_name,status,verified_at")
          .eq("owner_id", owner.ownerId).eq("invitation_id", owner.id).eq("asset_key", asset).maybeSingle();
        if (stored.error || !stored.data || stored.data.status !== "ready" || !stored.data.verified_at) throw new Error("Ảnh chưa đồng bộ. Hãy mở trên thiết bị có ảnh gốc.");
        const info = await client.storage.from("invitation-assets").info(stored.data.object_name);
        if (info.error || !info.data) throw new Error("Không kiểm tra được ảnh đã lưu.");
        map[asset] = stored.data.object_name;
      }
    }
    return map;
  };
  const checkout = async (plan: PaymentPlanKey, slug: string, onStage: (stage: CheckoutStage) => void, resumeOnly = false, bilingual = false) => {
    if (bilingual) throw new Error("Thiệp họp lớp hiện chỉ hỗ trợ tiếng Việt.");
    if (!resumeOnly) await save(reunionContentSchema.parse(content));
    const owner = identity.current;
    if (!owner) throw new Error("Hãy đăng nhập và lưu thiệp trước khi thanh toán.");
    const revision = canonicalJson([content, title, themeVariant]);
    return beginPublicationCheckout({
      invitationId: owner.id, plan, slug, expectedUpdatedAt: owner.updatedAt, resumeOnly, bilingual: false, onStage,
      uploadAssets: async () => {
        const map = await assets();
        if (editRevision.current !== revision) throw new Error("Thiệp vừa thay đổi. Hãy lưu lại.");
        return map;
      },
    });
  };
  const updatePublication = async (publication: z.infer<typeof publicationSchema>) => {
    if (inFlight.current) { setError("Đang lưu thiệp. Hãy đợi hoàn tất."); return; }
    setError("");
    const revision = canonicalJson([content, title, themeVariant]);
    try {
      await save(reunionContentSchema.parse(content));
      inFlight.current = true; setBusy(true);
      const map = await assets();
      const owner = identity.current;
      if (!owner) throw new Error("Hãy đăng nhập và lưu thiệp trước.");
      const { rewriteAssetReferences } = await import("@/lib/publication-assets");
      if (editRevision.current !== revision) throw new Error("Thiệp vừa thay đổi. Hãy lưu lại.");
      const response = await fetch(`/api/invitations/${owner.id}/publication/${publication.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedUpdatedAt: publication.updated_at, title,
          content: rewriteAssetReferences({ version: 1, reunion: content }, map, new Set()), themeConfiguration: theme }),
      });
      if (!response.ok) throw new Error("Không cập nhật được bản công khai. Bản trước vẫn được giữ.");
      await loadPublications(); setNotice("Đã cập nhật bản công khai.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Không cập nhật được xuất bản."); }
    finally { inFlight.current = false; setBusy(false); }
  };
  if (!loaded.content) return <main className="route-state"><p role="alert">{loaded.error}</p></main>;
  return <main id="main-content" className="editor-app reunion-workspace">
    <header className="editor-topbar"><Link href="/templates/the-reunion">Về chi tiết mẫu</Link>
      <label>Tên thiệp<input value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} /></label>
      <MinimumPlanIndicator result={requirements} selectedPlan={publishing ? publishingPlan : undefined} />
      <button type="button" disabled={busy} onClick={() => form.current?.querySelector("form")?.requestSubmit()}>Lưu bản nháp</button>
      <button type="button" disabled={busy} onClick={() => setPublishing(true)}>Xuất bản</button>
      <Link href={`/demo/the-reunion?draft=${id}`}>Xem trước</Link>
    </header>
    {notice && <p className="editor-save-hint" role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="reunion-workspace-grid"><div ref={form} inert={busy}>
      <label>Màu thiệp<select aria-label="Màu thiệp" value={themeVariant} onChange={(event) => setThemeVariant(event.target.value)}>
        <option value="original">Trang vở cũ</option><option value="school">Sân trường</option>
      </select></label>
      <ReunionContentEditor initial={loaded.content} onChange={setContent} save={save} images={(value, change) => <fieldset><legend>Ảnh kỷ niệm</legend>
        <label>Ảnh bìa<input type="file" accept={IMAGE_ACCEPT} onChange={async (event) => {
          const file = event.target.files?.[0]; if (!file) return;
          setBusy(true); setError("");
          try { change({ ...value, cover: galleryImageSchema.parse({ id: "cover", src: await localImageRepository.upload(file), alt: "Ảnh lớp", aspectRatio: 1.5 }) }); }
          catch (failure) { setError(failure instanceof Error ? failure.message : "Không lưu được ảnh."); }
          finally { setBusy(false); }
        }} /></label>
        <label>Thêm ảnh album<input type="file" accept={IMAGE_ACCEPT} multiple onChange={async (event) => {
          const files = Array.from(event.target.files ?? []);
          setBusy(true); setError("");
          try {
            if (value.gallery.length + files.length > 19) throw new Error("Basic hỗ trợ tối đa 20 ảnh kể cả ảnh bìa.");
            const uploaded = [];
            for (const file of files) uploaded.push(galleryImageSchema.parse({ id: crypto.randomUUID(), src: await localImageRepository.upload(file), alt: file.name, aspectRatio: 1.5 }));
            change({ ...value, gallery: [...value.gallery, ...uploaded] });
          } catch (failure) { setError(failure instanceof Error ? failure.message : "Không lưu được album."); }
          finally { setBusy(false); }
        }} /></label>
        {value.cover && <ReunionImageFields image={value.cover} onChange={(cover) => change({ ...value, cover })} />}
        {value.gallery.map((image) => <div key={image.id}><ReunionImageFields image={image} onChange={(next) => change({ ...value, gallery: value.gallery.map((item) => item.id === image.id ? next : item) })} />
          <button type="button" onClick={() => change({ ...value, gallery: value.gallery.filter((item) => item.id !== image.id) })}>Xóa ảnh</button></div>)}
      </fieldset>} />
    </div><iframe ref={frame} title="Xem trước thiệp họp lớp" src={`/demo/the-reunion?editorPreview=true&draft=${id}`} onLoad={preview} /></div>
    {publications.map((publication) => <div key={publication.id}><Link href={`/w/${publication.slug}`}>{publication.slug}</Link>
      <button type="button" disabled={busy} onClick={() => void updatePublication(publication)}>Cập nhật bản công khai</button></div>)}
    {publishing && <PublishingDialog initialPlan="basic" bilingualAvailable={false} independent invitationId={cloudId}
      requirements={requirements} onPlanChange={setPublishingPlan}
      brideName={content.className} groomName={content.schoolName} onCheckout={checkout}
      onPublished={() => { void loadPublications().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : "Không tải được xuất bản.")); }}
      onClose={() => setPublishing(false)} />}
  </main>;
}

function ReunionImageFields({ image, onChange }: {
  image: ReunionContent["gallery"][number]; onChange: (image: ReunionContent["gallery"][number]) => void;
}) {
  return <fieldset><legend>{image.id === "cover" ? "Chỉnh ảnh bìa" : "Chỉnh ảnh album"}</legend>
    <label>Mô tả ảnh<input required value={image.alt} maxLength={250} onChange={(event) => onChange({ ...image, alt: event.target.value })} /></label>
    <label>Chú thích ảnh<input value={image.caption} maxLength={300} onChange={(event) => onChange({ ...image, caption: event.target.value })} /></label>
    <label>Cách hiển thị<select aria-label={`Cách hiển thị ${image.id}`} value={image.crop} onChange={(event) => onChange({ ...image, crop: event.target.value === "contain" ? "contain" : "cover" })}>
      <option value="cover">Cắt vừa khung</option><option value="contain">Giữ toàn bộ ảnh</option>
    </select></label>
    <label>Vị trí ngang<input type="range" min={0} max={100} value={image.focalX} onChange={(event) => onChange({ ...image, focalX: Number(event.target.value) })} /></label>
    <label>Vị trí dọc<input type="range" min={0} max={100} value={image.focalY} onChange={(event) => onChange({ ...image, focalY: Number(event.target.value) })} /></label>
    <label>Tỷ lệ khung<input type="range" min={0.4} max={2.5} step={0.05} value={image.aspectRatio} onChange={(event) => onChange({ ...image, aspectRatio: Number(event.target.value) })} /></label>
  </fieldset>;
}
