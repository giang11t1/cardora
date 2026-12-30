"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type SetStateAction } from "react";
import { z } from "zod";
import { browserSupabase } from "@/lib/supabase/browser";
import { canonicalJson, type CloudIdentity, type CategoryAwareCloudRow } from "@/lib/cloud-invitation";
import { defaultReunionContent, reunionContentSchema, reunionDraftKey, reunionDraftSchema, reunionImages, updateReunionImage, type ReunionContent } from "@/lib/reunion-content";
import { defaultPresentation } from "@/lib/wedding-document";
import { defaultMusicSettings, localMusicRepository } from "@/lib/wedding-audio";
import { uploadInvitationMusic } from "@/lib/music-storage-upload";
import { MusicSettings } from "@/components/editor/MusicSettings";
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
import { ArrowLeft, Eye, Image as ImageIcon, MapPin, MoreHorizontal, Music2, Palette, Settings2 } from "lucide-react";
import { EditorTopbar, EditorTools, EditorPreviewCanvas, editorPreviewLayout, type EditorSheetSize, type EditorPreviewMode } from "@/components/atelier/EditorWorkspaceLayout";
import { useContinuousPreview } from "@/components/atelier/continuous-preview";
import { Logo } from "@/components/logo";
import { EditorAccountMenu } from "@/components/auth/EditorAccountMenu";
import { type ReunionEditorSection } from "./ReunionContentEditor";
import { QuickImages } from "@/components/atelier/quick-images";
import { useGallerySelection, scrollToGalleryImage } from "@/components/atelier/gallery-selection";
import { ImageAdjustment, imageAdjustmentTarget, type ImageAdjustmentTarget } from "@/components/atelier/image-adjustment";
import { ImageUploadQueue, useImageUploads } from "@/components/editor/ImageUploadQueue";
import type { ImageTouchPoint } from "@/lib/image-touch-gestures";
import { ModulePhoto } from "@/components/wedding/modules/ModulePhoto";

const publicationSchema = z.object({
  id: z.string().uuid(), slug: z.string(), updated_at: z.string(), legacy: z.boolean(), status: z.string(),
});
const subscribeHydration = () => () => {};
const subscribeViewport = (notify: () => void) => {
  const media = window.matchMedia("(max-width: 767px)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
const tools = [
  { id: "cover", label: "Trang bìa", icon: Palette },
  { id: "details", label: "Thông tin", icon: Settings2 },
  { id: "gallery", label: "Hình ảnh", icon: ImageIcon },
  { id: "events", label: "Tiện ích", icon: MapPin },
  { id: "music", label: "Âm nhạc", icon: Music2 },
] as const;
type Tool = (typeof tools)[number]["id"];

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
        return { content: row.content.reunion, title: row.title, themeVariant: row.theme_configuration.themeVariant ?? "original",
          theme: row.theme_configuration, error: "" };
      }
      const raw = localStorage.getItem(reunionDraftKey(id));
      if (raw) {
        const saved = reunionDraftSchema.parse(JSON.parse(raw));
        return { ...saved, theme: { ...defaultPresentation("the-reunion"), music: saved.music ?? defaultMusicSettings }, error: "" };
      }
      return { content: defaultReunionContent(), title: "Thiệp họp lớp", themeVariant: "original", theme: defaultPresentation("the-reunion"), error: "" };
    } catch { return { content: null, title: "", themeVariant: "original", theme: defaultPresentation("the-reunion"), error: "Không mở được bản nháp họp lớp. Hãy kiểm tra bộ nhớ hoặc mở bản tài khoản." }; }
  });
  const [content, setContent] = useState(loaded.content ?? defaultReunionContent());
  const currentContent = useRef(content);
  useLayoutEffect(() => { currentContent.current = content; }, [content]);
  const changeContent = useCallback((update: SetStateAction<ReunionContent>) => {
    const next = typeof update === "function" ? update(currentContent.current) : update;
    if (canonicalJson(currentContent.current) === canonicalJson(next)) return;
    currentContent.current = next;
    setContent(next);
  }, []);
  const [title, setTitle] = useState(loaded.title);
  const [themeVariant, setThemeVariant] = useState(loaded.themeVariant);
  const [music, setMusic] = useState(loaded.theme.music);
  const currentSettings = useRef({ title, themeVariant, music });
  useLayoutEffect(() => { currentSettings.current = { title, themeVariant, music }; }, [title, themeVariant, music]);
  const theme = useMemo(() => ({ ...loaded.theme, themeVariant, music }), [loaded.theme, themeVariant, music]);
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
  useEffect(() => { editRevision.current = canonicalJson([content, title, theme]); }, [content, title, theme]);
  const form = useRef<HTMLDivElement>(null);
  usePanelViewport(form, !!loaded.content);
  const frame = useRef<HTMLIFrameElement>(null);
  const canvasScroll = useRef<HTMLDivElement>(null);
  const continuousPreview = useContinuousPreview(frame, canvasScroll, !!loaded.content);
  const mobileViewport = useSyncExternalStore(subscribeViewport, () => window.matchMedia("(max-width: 767px)").matches, () => false);
  const [tool, setTool] = useState<Tool>("details");
  const [panelOpen, setPanelOpen] = useState<boolean | null>(null);
  const [sheetSize, setSheetSize] = useState<EditorSheetSize>("collapsed");
  const [moreTools, setMoreTools] = useState(false);
  const [mode, setMode] = useState<EditorPreviewMode>("mobile");
  const [zoom, setZoom] = useState(100);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [adjustment, setAdjustment] = useState<ImageAdjustmentTarget | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replacement = useRef<string | null>(null);
  const uploads = useImageUploads();
  const images = useMemo(() => reunionImages(content), [content]);
  const selected = images.find((image) => image.id === selectedImage);
  const chooseTool = (next: Tool) => {
    setTool(next); setPanelOpen(true); setMoreTools(false);
    if (mobileViewport) setSheetSize("medium");
    form.current?.scrollTo({ top: 0, behavior: "instant" });
  };
  const submit = () => form.current?.querySelector("form")?.requestSubmit();
  const persistLocal = () => {
    try {
      localStorage.setItem(reunionDraftKey(id), JSON.stringify(reunionDraftSchema.parse({
        version: 1, id, templateSlug: "the-reunion", content, title, themeVariant, music,
      })));
      return true;
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== "ZodError" ? failure.message : "Thông tin chưa hợp lệ. Hãy kiểm tra trước khi xem.");
      return false;
    }
  };
  const commitImage = (imageId: string, update: Parameters<typeof updateReunionImage>[2]) => {
    try {
      const next = reunionContentSchema.parse(updateReunionImage(currentContent.current, imageId, update));
      localStorage.setItem(reunionDraftKey(id), JSON.stringify(reunionDraftSchema.parse({
        version: 1, id, templateSlug: "the-reunion", content: next, ...currentSettings.current,
      })));
      changeContent(next);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không lưu được ảnh vào bản nháp.");
      return false;
    }
  };
  const replaceImage = (imageId: string, src: string) => {
    if (adjustment?.image.id === imageId) setAdjustment(null);
    return commitImage(imageId, (image) => ({ ...image, src, transform: undefined }));
  };
  const openImageFile = (imageId: string) => {
    if (uploads.busy) return;
    replacement.current = imageId;
    fileInput.current?.click();
  };
  const selectImage = (imageId: string, scroll = false) => {
    if (adjustment?.touches && adjustment.image.id !== imageId) setAdjustment(null);
    setSelectedImage(imageId); chooseTool("gallery");
    if (scroll) scrollToGalleryImage(frame.current, imageId);
  };
  const adjustImage = (imageId: string, touches?: ImageTouchPoint[]) => {
    const image = reunionImages(currentContent.current).find((item) => item.id === imageId);
    const target = image && imageAdjustmentTarget(frame.current, image, image.transform);
    if (!target) { setError("Ảnh chưa sẵn sàng. Hãy chờ ảnh tải xong rồi thử lại."); return; }
    if (touches && mobileViewport) setSheetSize("collapsed");
    setAdjustment(touches ? { ...target, touches } : target);
  };
  useGallerySelection(frame, selectedImage, selectImage, 0, openImageFile, !!loaded.content, adjustImage);
  const requirements = extractInvitationRequirements({ template_id: "the-reunion", content: { reunion: content }, theme_configuration: theme });
  const preview = useCallback(() => frame.current?.contentWindow?.postMessage({
    channel: "cardora:reunion-preview", draft: id, content, themeVariant, theme,
  }, window.location.origin), [id, content, themeVariant, theme]);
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
      const saved = reunionDraftSchema.parse({ version: 1, id, templateSlug: "the-reunion", content: next, title, themeVariant, music });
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
    const ids = new Set(reunionImages(content).map((image) => image.src).filter((src) => src.startsWith("local-image:")));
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
    if (music.trackId?.startsWith("local:")) {
      const asset = music.trackId;
      const local = await localMusicRepository.get(asset);
      if (local) map[asset] = await uploadInvitationMusic(client, owner.ownerId, owner.id, asset, local.blob);
      else {
        const stored = await client.from("invitation_asset_identities").select("object_name,status,verified_at")
          .eq("owner_id", owner.ownerId).eq("invitation_id", owner.id).eq("asset_key", asset).maybeSingle();
        if (stored.error || !stored.data || stored.data.status !== "ready" || !stored.data.verified_at) throw new Error("Nhạc chưa đồng bộ. Hãy mở trên thiết bị có tệp nhạc gốc.");
        const info = await client.storage.from("invitation-assets").info(stored.data.object_name);
        if (info.error || !info.data) throw new Error("Không kiểm tra được nhạc đã lưu.");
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
    const revision = canonicalJson([content, title, theme]);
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
    const revision = canonicalJson([content, title, theme]);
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
  return <main id="main-content" className="storefront editor-app reunion-workspace">
    <EditorTopbar>
      <Link href="/templates/the-reunion" className="editor-back" aria-label="Về chi tiết mẫu"><ArrowLeft size={18} /></Link>
      <Link href="/" className="editor-brand" aria-label="Cardora — trang chủ"><Logo /></Link>
      <label className="editor-project-name"><span className="sr-only">Tên thiệp</span><input value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} /></label>
      <span className="editor-save-hint" role="status" data-status={busy ? "saving" : notice ? "saved" : "local"} title={notice || "Bản nháp trên thiết bị"}>
        {busy ? "Đang lưu…" : notice || "Bản nháp trên thiết bị"}
      </span>
      <div className="editor-top-actions">
        <div className="editor-secondary-actions">
          <button type="button" className="editor-plain-button" disabled={busy} onClick={submit}>Lưu bản nháp</button>
          <EditorAccountMenu returnTo={row ? `/editor/cloud/${row.id}` : `/editor/${id}`} beforeNavigate={persistLocal} />
        </div>
        <Link href={`/demo/the-reunion?draft=${id}`} className="editor-preview-button" aria-label="Xem trước" target="_blank"
          onClick={(event) => {
            if (!persistLocal()) event.preventDefault();
          }}><Eye size={17} /><span>Xem trước</span></Link>
        <MinimumPlanIndicator result={requirements} selectedPlan={publishing ? publishingPlan : undefined} />
        <button type="button" className="editor-publish-button" disabled={busy} onClick={() => setPublishing(true)}>Xuất bản</button>
        <details className="editor-mobile-more"><summary aria-label="Thao tác khác"><MoreHorizontal size={20} /></summary><div>
          <button type="button" disabled={busy} onClick={(event) => { event.currentTarget.closest("details")!.open = false; submit(); }}>Lưu bản nháp</button>
          <EditorAccountMenu returnTo={row ? `/editor/cloud/${row.id}` : `/editor/${id}`} beforeNavigate={persistLocal} />
        </div></details>
      </div>
    </EditorTopbar>
    {error && <div className="editor-notice" role="alert"><span>{error}</span><button type="button" aria-label="Đóng thông báo" onClick={() => setError("")}>×</button></div>}
    <div className="editor-workarea">
      <EditorTools tools={tools} tool={tool} onSelect={chooseTool} panelOpen={panelOpen ?? !mobileViewport} onPanelOpen={setPanelOpen}
        sheetSize={sheetSize} onSheetSize={setSheetSize} mobileViewport={mobileViewport} moreTools={moreTools} onMoreTools={setMoreTools}
        panelContent={form} disabled={busy}>
      <div className="module-editor-fields" hidden={tool !== "cover"}>
      <label>Màu thiệp<select aria-label="Màu thiệp" value={themeVariant} onChange={(event) => setThemeVariant(event.target.value)}>
        <option value="original">Trang vở cũ</option><option value="school">Sân trường</option>
      </select></label>
      </div>
      <div hidden={tool !== "music"}><MusicSettings value={music} onChange={setMusic} rightsLabel="Tôi sở hữu hoặc đã được cấp quyền sử dụng bản nhạc này trong thiệp." /></div>
      <div className="editor-section" hidden={tool === "music" || tool === "cover"}>
      <ReunionContentEditor initial={loaded.content} value={content} onValueChange={changeContent} onChange={changeContent} save={save} activeSection={tool === "gallery" || tool === "events" ? tool : "details"}
        onInvalidSection={(section: ReunionEditorSection) => chooseTool(section)}
        images={(value, change) => <fieldset className="utilities-group module-editor-fields" hidden={tool !== "gallery"} data-section="gallery"><legend>Ảnh kỷ niệm</legend>
        <QuickImages images={images} selectedId={selectedImage} onSelect={(imageId) => selectImage(imageId, true)} onReplace={replaceImage} />
        <label>Ảnh bìa<input type="file" accept={IMAGE_ACCEPT} disabled={uploads.busy} onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void uploads.upload([file], (_, src) => replaceImage("hero", src));
          event.target.value = "";
        }} /></label>
        <label>Thêm ảnh album<input type="file" accept={IMAGE_ACCEPT} multiple disabled={uploads.busy} onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (value.gallery.length + files.length > 19) { setError("Basic hỗ trợ tối đa 20 ảnh kể cả ảnh bìa."); return; }
          void uploads.upload(files, (file, src) => {
            if (currentContent.current.gallery.length >= 19) { setError("Basic hỗ trợ tối đa 20 ảnh kể cả ảnh bìa."); return false; }
            const next = { ...currentContent.current, gallery: [...currentContent.current.gallery,
              galleryImageSchema.parse({ id: crypto.randomUUID(), src, alt: file.name, aspectRatio: 1.5 })] };
            try {
              localStorage.setItem(reunionDraftKey(id), JSON.stringify(reunionDraftSchema.parse({ version: 1, id, templateSlug: "the-reunion", content: next, ...currentSettings.current })));
              changeContent(next); return true;
            } catch (failure) { setError(failure instanceof Error ? failure.message : "Không lưu được album."); return false; }
          });
          event.target.value = "";
        }} /></label>
        <ImageUploadQueue queue={uploads} />
        {selected && <div className="module-editor-fields"><h3>{selected.section}</h3>
          <ModulePhoto image={selected} />
          <button type="button" className="button" onClick={() => openImageFile(selected.id)}>Đổi ảnh</button>
          <button type="button" onClick={() => adjustImage(selected.id)}>Căn chỉnh ảnh</button>
          <button type="button" onClick={() => commitImage(selected.id, (image) => {
            const original = reunionImages(defaultReunionContent()).find((item) => item.id === selected.id);
            return { ...image, src: selected.defaultSrc, transform: undefined, crop: original?.crop ?? "cover",
              focalX: original?.focalX ?? 50, focalY: original?.focalY ?? 50, aspectRatio: original?.aspectRatio ?? image.aspectRatio };
          })}>Khôi phục ảnh mặc định</button>
          <ReunionImageFields image={selected} onChange={(next) => commitImage(selected.id, (image) => ({ ...image, alt: next.alt, caption: next.caption,
            crop: next.crop, focalX: next.focalX, focalY: next.focalY, aspectRatio: next.aspectRatio,
            transform: next.crop === image.crop && next.focalX === image.focalX && next.focalY === image.focalY ? image.transform : undefined }))} />
          {selected.id.startsWith("gallery:") && <button type="button" onClick={() => {
            change({ ...value, gallery: value.gallery.filter((image) => `gallery:${image.id}` !== selected.id) }); setSelectedImage(null);
          }}>Xóa ảnh</button>}
        </div>}
      </fieldset>} />
      </div>
      {publications.map((publication) => <div className="module-editor-fields" key={publication.id}><h3>Bản công khai</h3>
        <Link href={`/w/${publication.slug}`}>{publication.slug}</Link>
        <button type="button" className="button button-outline" disabled={busy} onClick={() => void updatePublication(publication)}>Cập nhật bản công khai</button>
      </div>)}
      </EditorTools>
      <EditorPreviewCanvas templateName="The Reunion" cover={tool === "cover"} mode={mode} onMode={setMode} canvasScroll={canvasScroll} frame={frame}
        iframe={{ title: "Xem trước thiệp họp lớp", src: `/demo/the-reunion?editorPreview=true&draft=${id}`, onLoad: preview }}
        height={continuousPreview.height} layout={editorPreviewLayout(mode, zoom, continuousPreview.availableWidth, mobileViewport)}
        onZoom={setZoom} onReplay={() => canvasScroll.current?.scrollTo({ top: 0, behavior: "instant" })} />
      <aside className="editor-inspector" aria-label="Thông tin thiệp"><h2>Thiệp của bạn</h2>
        <details open><summary>Thông tin chung</summary><dl>
          <div><dt>Mẫu</dt><dd>The Reunion</dd></div><div><dt>Lớp</dt><dd>{content.className}</dd></div>
          <div><dt>Trường</dt><dd>{content.schoolName}</dd></div>
        </dl><button type="button" className="text-link" onClick={() => chooseTool("details")}>Chỉnh sửa thông tin</button></details>
      </aside>
    </div>
    <input ref={fileInput} type="file" hidden accept={IMAGE_ACCEPT} aria-label="Thay ảnh đã chọn" onChange={(event) => {
      const file = event.target.files?.[0], imageId = replacement.current;
      if (file && imageId) void uploads.upload([file], (_, src) => replaceImage(imageId, src));
      event.target.value = "";
    }} />
    {adjustment && <ImageAdjustment key={adjustment.image.id} target={adjustment} onCancel={() => setAdjustment(null)}
      onReplace={() => { const imageId = adjustment.image.id; setAdjustment(null); openImageFile(imageId); }}
      onApply={(transform) => commitImage(adjustment.image.id, (image) => ({ ...image, transform }))} />}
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
  return <fieldset><legend>Thiết lập ảnh</legend>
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
