"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { HeaderLanguageSwitcher } from "@/components/i18n/HeaderLanguageSwitcher";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from "react";
import { forEachCheckoutAsset, measureCheckoutStep } from "@/lib/checkout-performance";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronUp, Eye, Image as ImageIcon, Layers3, LayoutTemplate, MapPin, MessageCircleHeart, Monitor, MoreHorizontal, Music2, Palette, Settings2, Smartphone, Sparkles, X } from "lucide-react";
import { draftSchema, useDemoStorage } from "@/lib/demo-store";
import { applyDraft, createInitialDraft } from "@/lib/draft";
import { savedArtworkSchema } from "@/lib/atelier";
import { weddingForTemplate, type WeddingData } from "@/lib/wedding";
import type { TemplateInfo } from "@/lib/catalog";
import { WeddingEditor } from "../wedding-editor";
import { WeddingDocumentSettings, type DocumentTab } from "../editor/WeddingDocumentSettings";
import { projectWeddingData, resolveWeddingDocument } from "@/lib/wedding-document";
import { Logo } from "../logo";
import { QuickImages } from "./quick-images";
import { PublishingDialog } from "./publishing-dialog";
import { RepublishingDialog } from "./republishing-dialog";
import { publicationStateSchema, republicationResultSchema, type InvitationPublicationState, type RepublicationResult } from "@/lib/invitation-publication";
import { scrollToGalleryImage, useGallerySelection } from "./gallery-selection";
import { invitationImageKey, invitationImageOverridesSchema, invitationImages } from "@/lib/invitation-images";
import { localizeDefaultDocument, localizeDefaultWedding } from "@/lib/i18n/default-wedding";
import { localImageRepository, IMAGE_ACCEPT } from "@/lib/wedding-images";
import { ImageUploadQueue, useImageUploads } from "../editor/ImageUploadQueue";
import { ModulePhoto } from "../wedding/modules/ModulePhoto";
import { HeroBackgroundSettings } from "../editor/HeroBackgroundSettings";
import { heroBackgroundDefaults, type HeroBackground } from "@/lib/hero-background";
import { useTextSelection } from "./text-selection";
import { useInvitationTextEditor } from "./text-editor";
import { TextEditorPanel } from "../editor/TextEditorPanel";
import { bindingValue, type CanvasSelection, type TextSelection } from "@/lib/invitation-text";
import { useContinuousPreview } from "./continuous-preview";
import { useSectionNavigation } from "./section-navigation";
import { demoUrl } from "@/lib/demo-navigation";
import { nameSchema, publishingValidationError } from "@/lib/publishing-validation";
import { useVariantPresentation } from "../templates/use-variant-presentation";
import { ThemeSwatches } from "../templates/template-theme";
import { themeHref } from "@/lib/template-themes";
import { browserSupabase } from "@/lib/supabase/browser";
import { canonicalJson, cloudContentSchema, type CloudIdentity } from "@/lib/cloud-invitation";
import { weddingPresentationSchema, presentationKey } from "@/lib/wedding-document";
import { freshInvitationWedding, isDraftId } from "@/lib/wedding-drafts";
import { localMusicRepository } from "@/lib/wedding-audio";
import { suspendAllMusic } from "../wedding/music/playback";
import { EditorAccountMenu } from "../auth/EditorAccountMenu";
import { MinimumPlanIndicator, useMinimumPlan } from "./MinimumPlanIndicator";
import { giftPublicationError } from "@/lib/invitation-requirements";
import { useInitialEditorState } from "./use-initial-editor-state";
import { beginPublicationCheckout, type CheckoutStage } from "@/lib/payment-checkout-browser";
import type { PaymentPlanKey } from "@/lib/payment-plans";
import type { WeddingDraft } from "@/lib/wedding-draft-schema";
import { publishLoginUrl, publishSession } from "@/lib/publish-auth";
import { useAccountSession } from "../auth/AccountNav";
import { InvitationSaveError, updateInvitationDraft } from "@/lib/invitation-save";
import { invalidateInvitationDashboard } from "@/lib/invitation-dashboard-cache";
import { ImageAdjustment, imageAdjustmentTarget, type ImageAdjustmentTarget } from "./image-adjustment";
import type { ImageTouchPoint } from "@/lib/image-touch-gestures";
import { usePanelViewport } from "./use-panel-viewport";
import { uploadInvitationImage } from "@/lib/image-storage-upload";
import { uploadInvitationMusic } from "@/lib/music-storage-upload";
import { editorLocalAssets, editorMediaStatus, type EditorAssetIdentity } from "@/lib/editor-media-status";

const MOBILE_VIEWPORT_WIDTH = 390;
const MOBILE_PREVIEW_WIDTH = 460;
const PREVIEW_GUTTER = 20;
type SaveStatus = "local" | "unsynced" | "saving" | "saved" | "publishing" | "error";
const saveStatusText: Record<SaveStatus, { label: string; detail: string }> = {
  local: { label: "Lưu trên thiết bị", detail: "Bản nháp được lưu trên trình duyệt này, chưa lưu vào tài khoản." },
  unsynced: { label: "Chưa đồng bộ", detail: "Có thay đổi mới chưa lưu vào tài khoản. Bản nháp vẫn được giữ trên thiết bị." },
  saving: { label: "Đang lưu...", detail: "Đang lưu bản nháp vào tài khoản." },
  saved: { label: "Đã lưu vào tài khoản", detail: "Bản nháp đã được đồng bộ với tài khoản." },
  publishing: { label: "Đang xuất bản...", detail: "Đang đồng bộ ảnh, nhạc và xuất bản thiệp." },
  error: { label: "Lỗi đồng bộ", detail: "Không thể lưu vào tài khoản. Bản nháp vẫn được giữ trên thiết bị." },
};

const subscribeViewport = (callback: () => void) => {
  const media = window.matchMedia("(max-width: 767px)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
};
const subscribeEditorLocation = () => () => {};
const tools = [
  { id: "cover", label: "Trang bìa", icon: Palette },
  { id: "details", label: "Thông tin", icon: Settings2 },
  { id: "gallery", label: "Hình ảnh", icon: ImageIcon },
  { id: "events", label: "Tiện ích", icon: MapPin },
  { id: "music", label: "Âm nhạc", icon: Music2 },
  { id: "gift", label: "Quà mừng cưới", icon: LayoutTemplate },
  { id: "wishes", label: "Lời chúc trực tiếp", icon: MessageCircleHeart },
  { id: "animation", label: "Hiệu ứng", icon: Sparkles },
] as const;
type Tool = (typeof tools)[number]["id"];

export function EditorWorkspace({ template, initialWedding, storageId, cloud }: { template: TemplateInfo; initialWedding?: WeddingData; storageId?: string; cloud?: CloudIdentity }) {
  const { t, locale } = useAppLocale();
  const router = useRouter();
  const account = useAccountSession();
  const editorLocation = useSyncExternalStore(subscribeEditorLocation, () => `${window.location.pathname}${window.location.search}${window.location.hash}`, () => "");
  const mobileViewport = useSyncExternalStore(subscribeViewport, () => window.matchMedia("(max-width: 767px)").matches, () => false);
  const initialEditorState = useInitialEditorState(storageId ?? template.slug);
  const wedding = useMemo(() => initialWedding ?? (initialEditorState === "fresh" ? freshInvitationWedding(template) : weddingForTemplate(template)), [template, initialWedding, initialEditorState]);
  const initialEditorWedding = wedding;
  const initialDraft = useMemo(() => {
    if (initialWedding || initialEditorState !== "fresh") return createInitialDraft(wedding);
    return { ...createInitialDraft(initialEditorWedding), rsvpEnabled: initialEditorWedding.rsvp.enabled };
  }, [initialWedding, initialEditorState, initialEditorWedding, wedding]);
  const draft = useDemoStorage(`hy:draft:${storageId ?? template.slug}`, draftSchema, initialDraft);
  const [editingState, setEditingState] = useState<{ value: WeddingDraft; base: WeddingDraft } | null>(null);
  let liveDraft = editingState?.value ?? draft.value;
  if (editingState && JSON.stringify(editingState.base) !== JSON.stringify(draft.value)) {
    const keys = new Set([...Object.keys(editingState.base), ...Object.keys(draft.value)] as (keyof WeddingDraft)[]);
    const externalChanges = Object.fromEntries([...keys]
      .filter((key) => JSON.stringify(draft.value[key]) !== JSON.stringify(editingState.base[key]))
      .map((key) => [key, draft.value[key]]));
    liveDraft = { ...editingState.value, ...externalChanges };
    setEditingState({ value: liveDraft, base: draft.value });
  }
  const setLiveDraft = (value: WeddingDraft) => setEditingState({ value, base: draft.value });
  const artwork = useDemoStorage(`hy:artwork:${storageId ?? template.slug}:v1`, savedArtworkSchema, null);
  const presentation = useVariantPresentation(template, wedding, storageId ?? template.slug, true);
  const presentationDefault = presentation.initial;
  const overrides = useDemoStorage(invitationImageKey(storageId ?? template.slug), invitationImageOverridesSchema, {});
  const projectName = useDemoStorage(`hy:project-name:${storageId ?? template.slug}:v1`, nameSchema, `Thiệp cưới ${template.name}`);
  const minimumPlan = useMinimumPlan({ templateId: template.slug, content: { version: 1, wedding, draft: draft.value, artwork: artwork.value, images: overrides.value }, presentation: presentation.value, draft: liveDraft, readError: initialEditorState === "pending" || initialEditorState === "unavailable" || !!(draft.readError || artwork.readError || overrides.readError || presentation.readError) });
  const [name, setName] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("animation");
  const [panelOpen, setPanelOpen] = useState<boolean | null>(null);
  const [sheetSize, setSheetSize] = useState<"collapsed" | "medium" | "expanded">("collapsed");
  const [moreTools, setMoreTools] = useState(false);
  const dragStart = useRef<number | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const requirementsKey = JSON.stringify(minimumPlan);
  const [publishingSelection, setPublishingSelection] = useState<{ plan: PaymentPlanKey; requirementsKey: string; bilingual: boolean }>();
  const onPublishingPlanChange = useCallback((plan: PaymentPlanKey, bilingual = false) => {
    setPublishingSelection((current) => current?.plan === plan && current.requirementsKey === requirementsKey && current.bilingual === bilingual ? current : { plan, requirementsKey, bilingual });
  }, [requirementsKey, setPublishingSelection]);
  const [hasPublications, setHasPublications] = useState(false);
  const [legacyUpdate, setLegacyUpdate] = useState(false);
  const [publishingInvitationId, setPublishingInvitationId] = useState<string | undefined>();
  const [publication, setPublication] = useState<InvitationPublicationState | null>(null);
  const [publicationLoading, setPublicationLoading] = useState(!!cloud);
  const [localChangeCount, setLocalChangeCount] = useState(0);
  const [savedChangeCount, setSavedChangeCount] = useState(0);
  const [savedEditorRevision, setSavedEditorRevision] = useState<string | null>(cloud?.editorRevision ?? null);
  const editorRevision = canonicalJson([template.slug, name ?? projectName.value, liveDraft, artwork.value, presentation.value, overrides.value]);
  const hasLocalChanges = savedEditorRevision !== null ? editorRevision !== savedEditorRevision : localChangeCount !== savedChangeCount || name !== null;
  const [mode, setMode] = useState<"mobile" | "desktop">("mobile");
  const [zoom, setZoom] = useState(100);
  const revision = 0;
  const [notice, setNotice] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(cloud ? "saved" : "local");
  const saving = useRef(false);
  const activeSave = useRef<Promise<CloudIdentity | false> | null>(null);
  const latestSave = useRef<(forPublishing: boolean) => Promise<CloudIdentity | false>>(async () => false);
  const [saveConflict, setSaveConflict] = useState(false);
  const publishingInFlight = useRef(false);
  const changeVersion = useRef(0);
  const syncedVersion = useRef(0);
  const identity = useRef<CloudIdentity | undefined>(cloud);
  const [mediaIdentity, setMediaIdentity] = useState<{ id: string; ownerId: string } | "loading" | "none" | "error">(cloud ?? "loading");
  const [mediaCheckRevision, setMediaCheckRevision] = useState(0);
  const [mediaResult, setMediaResult] = useState<{ key: string; status: "local" | "pending" | "error" | null } | null>(null);
  const [dismissedMediaError, setDismissedMediaError] = useState<string | null>(null);
  const [syncFailure, setSyncFailure] = useState<{ key: string; message: string } | null>(null);
  const [retryingSync, setRetryingSync] = useState(false);
  const mediaKeys = JSON.stringify(editorLocalAssets([wedding, draft.value, artwork.value, overrides.value, presentation.value]));
  const mediaCheckKey = JSON.stringify([mediaKeys, mediaIdentity, mediaCheckRevision]);
  useEffect(() => {
    let active = true;
    const keys: string[] = JSON.parse(mediaKeys);
    if (!keys.length || mediaIdentity === "loading") return;
    if (mediaIdentity === "none" || mediaIdentity === "error") {
      const status = mediaIdentity === "none" ? "local" : "error";
      const timer = window.setTimeout(() => { if (active) setMediaResult({ key: mediaCheckKey, status }); }, 0);
      return () => { active = false; window.clearTimeout(timer); };
    }
    const check = async () => {
      const client = browserSupabase();
      if (!client) throw new Error("Media status service is unavailable.");
      const rows: EditorAssetIdentity[] = [];
      for (let offset = 0; offset < keys.length; offset += 40) {
        const result = await client.from("invitation_asset_identities").select("asset_key,status,verified_at")
          .eq("owner_id", mediaIdentity.ownerId).eq("invitation_id", mediaIdentity.id).in("asset_key", keys.slice(offset, offset + 40));
        if (result.error || !Array.isArray(result.data)) throw new Error("Could not check media status.", { cause: result.error });
        for (const row of result.data) {
          if (typeof row.asset_key !== "string" || (row.status !== "uploading" && row.status !== "ready")
            || (row.verified_at !== null && typeof row.verified_at !== "string")) throw new Error("Invalid media status.");
          rows.push(row);
        }
      }
      if (active) setMediaResult({ key: mediaCheckKey, status: editorMediaStatus(keys, rows) });
    };
    void check().catch((error: unknown) => {
      console.error("[editor] Could not check media sync status.", error);
      if (active) setMediaResult({ key: mediaCheckKey, status: "error" });
    });
    return () => { active = false; };
  }, [mediaKeys, mediaIdentity, mediaCheckKey]);
  useEffect(() => {
    if (mediaResult?.key !== mediaCheckKey || (mediaResult.status !== "local" && mediaResult.status !== "pending") || typeof mediaIdentity !== "object") return;
    const timer = window.setTimeout(() => setMediaCheckRevision((value) => value + 1), mediaResult.status === "pending" ? 5000 : 30000);
    return () => window.clearTimeout(timer);
  }, [mediaResult, mediaCheckKey, mediaIdentity]);
  const markChanged = () => { changeVersion.current++; setLocalChangeCount(changeVersion.current); setSaveStatus((status) => status === "saved" ? "unsynced" : status); };
  useEffect(() => {
    const changed = () => { changeVersion.current++; setLocalChangeCount(changeVersion.current); setSaveStatus((status) => status === "saved" ? "unsynced" : status); };
    window.addEventListener("hy-studio-storage", changed);
    window.addEventListener("storage", changed);
    return () => { window.removeEventListener("hy-studio-storage", changed); window.removeEventListener("storage", changed); };
  }, []);
  const refreshPublication = async (id = identity.current?.id, acceptPublishedRevision = false) => {
    if (!id) return null;
    const response = await fetch(`/api/invitations/${id}/publication`, { cache: "no-store" });
    if (!response.ok) throw new Error("Không tải được trạng thái xuất bản. Hãy thử lại.");
    const state = publicationStateSchema.parse(await response.json());
    setPublication(state);
    if (acceptPublishedRevision && identity.current?.id === id && state.draftRevision === identity.current.draftRevision) {
      identity.current = { ...identity.current, updatedAt: state.updatedAt };
      const client = browserSupabase();
      const { data: { user } } = client ? await client.auth.getUser() : { data: { user: null } };
      if (user?.id === identity.current.ownerId) localStorage.setItem(`hy:cloud-invitation:${user.id}:${storageId ?? template.slug}`, JSON.stringify(identity.current));
    }
    return state;
  };
  const refreshPublicationRef = useRef(refreshPublication);
  useLayoutEffect(() => { refreshPublicationRef.current = refreshPublication; });
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        let id = cloud?.id;
        if (!id) {
          const client = browserSupabase();
          if (!client) { if (active && !identity.current) setMediaIdentity("none"); return; }
          const { data: { user }, error: authError } = await client.auth.getUser();
          if (!user) {
            if (authError && authError.name !== "AuthSessionMissingError") throw authError;
            if (active && !identity.current) setMediaIdentity("none");
            return;
          }
          const raw = localStorage.getItem(`hy:cloud-invitation:${user.id}:${storageId ?? template.slug}`);
          if (!raw) { if (active && !identity.current) setMediaIdentity("none"); return; }
          const mapping: unknown = JSON.parse(raw);
          if (!mapping || typeof mapping !== "object" || !("id" in mapping) || typeof mapping.id !== "string"
            || !isDraftId(mapping.id) || !("ownerId" in mapping) || mapping.ownerId !== user.id) throw new Error("Thông tin thiệp đã lưu không hợp lệ.");
          id = mapping.id;
          if ("updatedAt" in mapping && typeof mapping.updatedAt === "string" && "draftRevision" in mapping && typeof mapping.draftRevision === "string") {
            const editorRevision = "editorRevision" in mapping && typeof mapping.editorRevision === "string" ? mapping.editorRevision : undefined;
            identity.current = { id, ownerId: user.id, updatedAt: mapping.updatedAt, draftRevision: mapping.draftRevision, editorRevision };
            if (active) setMediaIdentity({ id, ownerId: user.id });
            if (editorRevision) setSavedEditorRevision(editorRevision);
          } else {
            if (active && !identity.current) setMediaIdentity("none");
          }
        }
        if (active) await refreshPublicationRef.current(id, true);
      })().catch((error) => { if (active) { if (!identity.current) setMediaIdentity("error"); setNotice(error instanceof Error ? error.message : "Không tải được trạng thái xuất bản."); } })
        .finally(() => { if (active) setPublicationLoading(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [cloud?.id, storageId, template.slug]);
  useEffect(() => {
    if (!publication?.paid || !publication.expiresAt || publication.expired) return;
    const expiresAt = Date.parse(publication.expiresAt);
    const timer = window.setInterval(() => {
      if (Date.now() >= expiresAt) setPublication((previous) => previous ? { ...previous, expired: true } : previous);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [publication?.paid, publication?.expiresAt, publication?.expired]);
  const [selection, setSelection] = useState<CanvasSelection>(null);
  const [adjustment, setAdjustment] = useState<ImageAdjustmentTarget | null>(null);
  const selectedImage = selection?.kind === "image" ? selection.id : null;
  const selectedText = selection?.kind === "text" ? selection : null;
  const [imageHistory, setImageHistory] = useState<{ undo: { id: string; before: string; after: string }[]; redo: { id: string; before: string; after: string }[] }>({ undo: [], redo: [] });
  const [heroHistory, setHeroHistory] = useState<{ undo: { settings: HeroBackground; override?: string }[]; redo: { settings: HeroBackground; override?: string }[] }>({ undo: [], redo: [] });
  const frame = useRef<HTMLIFrameElement>(null);
  const liveDraftRef = useRef(liveDraft);
  useLayoutEffect(() => { liveDraftRef.current = liveDraft; }, [liveDraft]);
  useEffect(() => {
    const element = frame.current;
    if (!element || initialEditorState === "pending") return;
    let child: Window | null = null;
    const send = () => child?.dispatchEvent(new CustomEvent("hy-editor-live-draft", { detail: liveDraftRef.current }));
    const attach = () => {
      child?.removeEventListener("hy-editor-preview-hydrated", send);
      child = element.contentWindow;
      child?.addEventListener("hy-editor-preview-hydrated", send);
      send();
    };
    element.addEventListener("load", attach);
    attach();
    return () => { element.removeEventListener("load", attach); child?.removeEventListener("hy-editor-preview-hydrated", send); };
  }, [initialEditorState]);
  useEffect(() => {
    frame.current?.contentWindow?.dispatchEvent(new CustomEvent("hy-editor-live-draft", { detail: liveDraft }));
  }, [liveDraft]);
  const navigateSection = useSectionNavigation(frame);
  const details = useRef<HTMLDivElement>(null);
  const panelContent = useRef<HTMLDivElement>(null);
  usePanelViewport(panelContent, initialEditorState !== "pending");
  const canvasScroll = useRef<HTMLDivElement>(null);
  const preview = useContinuousPreview(frame, canvasScroll, initialEditorState !== "pending");
  const phoneFrame = mode === "mobile";
  const canvasWidth = phoneFrame ? MOBILE_VIEWPORT_WIDTH : 1000;
  // 100% zoom shows the 390px mobile viewport at 460px; the frame never exceeds the workspace.
  const baseScale = phoneFrame ? MOBILE_PREVIEW_WIDTH / MOBILE_VIEWPORT_WIDTH : 1;
  const fitScale = Math.max(0.05, (preview.availableWidth - (mobileViewport ? 0 : PREVIEW_GUTTER * 2)) / canvasWidth);
  const previewScale = Math.min(zoom / 100 * baseScale, fitScale);
  const effectiveZoom = Math.round(previewScale / baseScale * 100);
  const fitZoom = Math.max(25, Math.min(200, Math.floor(fitScale / baseScale * 100)));
  const fileInput = useRef<HTMLInputElement>(null);
  const imageUploads = useImageUploads();
  const replacementTarget = useRef<string | null>(null);
  const replaceCurrent = useRef<(id: string, src: string) => boolean>(() => false);
  const isPanelOpen = panelOpen ?? !mobileViewport;
  const legacyData = applyDraft(wedding, liveDraft);
  const resolved = resolveWeddingDocument(legacyData, presentation.value, template.slug);
  const data = projectWeddingData(legacyData, resolved);
  const textEditor = useInvitationTextEditor({
    draft: { ...draft, value: liveDraft, save: (value) => {
      if (!details.current?.querySelector(".editor-form")) return draft.save(value);
      setLiveDraft(value);
      return true;
    } }, document: presentation, resolved, selection: selectedText, select: setSelection, templateSlug: template.slug,
    defaults: { draft: initialDraft, data: wedding, document: resolveWeddingDocument(wedding, presentationDefault, template.slug) },
  });
  const selectText = (text: TextSelection | null) => {
    if (adjustment?.touches) setAdjustment(null);
    if (!text) { setSelection(null); return null; }
    const value = text.binding && /^(?:headline|gift:(?:heading|description)|event:.*:(?:title|venue)|story:.*:(?:date|title|description))$/.test(text.binding)
      ? text.content : bindingValue(text.binding, liveDraft, resolved, data) ?? text.content;
    const next = { ...text, value };
    setSelection(next);
    return next;
  };
  const contentLocale = locale;
  const images = invitationImages(localizeDefaultWedding(legacyData, resolved, contentLocale, liveDraft.customHeadline), localizeDefaultDocument(resolved, contentLocale), overrides.value, presentation.value.useTemplateHero ? null : artwork.value, template.slug);
  useEffect(() => {
    const transforms = presentation.value.imageTransforms;
    if (!transforms) return;
    const next = { ...transforms };
    let changed = false;
    for (const image of images) {
      if (next[image.id]?.source && next[image.id].source !== image.src) {
        delete next[image.id];
        changed = true;
      }
    }
    if (!changed) return;
    const timer = window.setTimeout(() => {
      if (!presentation.save({ ...presentation.value, imageTransforms: next })) setNotice("Không đặt lại được căn chỉnh cho ảnh mới. Hãy kiểm tra bộ nhớ trình duyệt.");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [images, presentation]);
  const returnTo = cloud ? `/editor/cloud/${cloud.id}` : `/editor/${storageId ?? template.slug}`;
  const previewEditorUrl = new URL(editorLocation || returnTo, "https://cardora.invalid");
  previewEditorUrl.searchParams.delete("publish");
  previewEditorUrl.searchParams.delete("localDraft");
  if (cloud && storageId) previewEditorUrl.searchParams.set("localDraft", storageId);
  const previewReturnTo = `${previewEditorUrl.pathname}${previewEditorUrl.search}${previewEditorUrl.hash}`;
  const demoHref = themeHref(`${demoUrl(template.slug, { draftId: storageId, autoPreview: true, returnTo: cloud ? `/editor/${storageId ?? template.slug}` : previewReturnTo })}&freshEditor=${initialEditorState === "fresh"}${cloud ? `&${new URLSearchParams({ publishReturn: previewReturnTo })}` : ""}`, resolved.resolvedThemeVariant);
  const editorPreview = `/demo/${template.slug}?${storageId ? `draft=${storageId}&` : ""}editorPreview=true&continuousEditor=true&freshEditor=${initialEditorState === "fresh"}`;
  const settingsTab: DocumentTab = tool === "cover" || tool === "details" ? "animation" : tool;
  const replayInvitation = () => {
    if (adjustment?.touches) setAdjustment(null);
    const child = frame.current?.contentWindow;
    if (!child) return;
    canvasScroll.current?.scrollTo({ top: 0, behavior: "instant" });
    child.dispatchEvent(new Event("hy-animation-restart"));
  };
  const chooseTool = (next: Tool) => {
    if (adjustment?.touches) setAdjustment(null);
    setTool(next); setPanelOpen(true);
    if (mobileViewport) { setSheetSize("medium"); setMoreTools(false); }
    if (next === "cover" && !mobileViewport) {
      canvasScroll.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  const selectImage = (id: string, scroll = false) => {
    if (adjustment?.touches && adjustment.image.id !== id) setAdjustment(null);
    setSelection({ kind: "image", id });
    chooseTool(id === "hero-background" ? "cover" : "gallery");
    if (mobileViewport && !scroll) setSheetSize("collapsed");
    if (scroll && !scrollToGalleryImage(frame.current, id)) setNotice("Không tìm thấy ảnh trong bản xem trước. Hãy bật phần album và mở thiệp.");
  };
  const openImageFile = (id: string) => {
    if (imageUploads.busy) return;
    replacementTarget.current = id;
    fileInput.current?.click();
  };
  const adjustImage = (id: string, touches?: ImageTouchPoint[]) => {
    const image = images.find((item) => item.id === id);
    const saved = presentation.value.imageTransforms?.[id] ?? (id === "closing-background" && !overrides.value[id] ? presentation.value.imageTransforms?.hero : undefined);
    const target = image && imageAdjustmentTarget(frame.current, image, saved);
    if (!target) { setNotice("Ảnh chưa sẵn sàng. Hãy mở phần chứa ảnh, chờ ảnh tải xong rồi thử lại."); return; }
    setAdjustment(touches ? { ...target, touches } : target);
  };
  useGallerySelection(frame, selectedImage, (id) => selectImage(id), revision, openImageFile, initialEditorState !== "pending", adjustImage);
  useTextSelection(frame, selection, selectText, textEditor.commit, (value) => { if (selectedText) setSelection({ ...selectedText, value }); }, initialEditorState !== "pending");
  const heroSettings = presentation.value.heroBackground ?? heroBackgroundDefaults(template.slug);
  const replaceImage = (id: string, src: string, record = true) => {
    if (adjustment?.image.id === id) setAdjustment(null);
    const image = images.find((item) => item.id === id);
    if (!image) { setNotice("Ảnh không còn trong thiệp."); return false; }
    const resetBackground = id === "hero-background" && src === image.defaultSrc;
    if (image.src === src && !(resetBackground && id in overrides.value)) return true;
    if ((image.section === "Địa điểm" || image.section === "Quà mừng cưới") && !overrides.value[`default:${id}`] && !overrides.save({ ...overrides.value, [`default:${id}`]: image.src })) {
      setNotice("Không lưu được ảnh mặc định. Hãy kiểm tra bộ nhớ trình duyệt.");
      return false;
    }
    const imageTransforms = { ...presentation.value.imageTransforms };
    delete imageTransforms[id];
    const nextPresentation = { ...presentation.value, imageTransforms };
    if (id === "hero-background" && !resetBackground && !heroSettings.visible && !presentation.save({ ...nextPresentation, heroBackground: { ...heroSettings, visible: true } })) {
      setNotice("Không lưu được thiết lập ảnh nền. Hãy kiểm tra bộ nhớ trình duyệt.");
      return false;
    }
    const saved = image.section === "Album ảnh"
      ? presentation.save({ ...nextPresentation, galleryImages: resolved.galleryImages.map((item) => `gallery:${item.id}` === id ? { ...item, src } : item) })
      : image.section === "Địa điểm"
      ? presentation.save({ ...nextPresentation, weddingEvents: resolved.weddingEvents.map((event) => `venue:${event.id}` === id ? { ...event, image: src } : event) })
      : image.section === "Quà mừng cưới"
      ? (() => {
        const [, side, field] = id.split(":");
        if ((side !== "bride" && side !== "groom") || (field !== "avatar" && field !== "qr")) return false;
        const recipients = resolved.giftSettings.recipients;
        return presentation.save({ ...nextPresentation, giftSettings: { ...resolved.giftSettings, recipients: { ...recipients, [side]: { ...recipients[side], [field === "qr" ? "qrImage" : "avatar"]: src } } } });
      })()
      : (() => {
        const next = { ...overrides.value };
        if (resetBackground) delete next[id];
        else next[id] = src;
        return overrides.save(next);
      })();
    if (!saved) {
      setNotice("Không lưu được ảnh thay thế. Hãy kiểm tra bộ nhớ trình duyệt.");
      return false;
    }
    if (record && id === "hero-background") setHeroHistory((history) => ({ undo: [...history.undo.slice(-49), { settings: presentation.value.heroBackground ?? heroBackgroundDefaults(template.slug), override: overrides.value[id] }], redo: [] }));
    else if (record) setImageHistory((history) => ({ undo: [...history.undo.slice(-49), { id, before: image.src, after: src }], redo: [] }));
    return true;
  };
  useLayoutEffect(() => { replaceCurrent.current = replaceImage; });
  const moveImageHistory = (direction: "undo" | "redo") => {
    const entry = imageHistory[direction].at(-1);
    if (!entry) return;
    const current = images.find((item) => item.id === entry.id);
    if (!current || current.src !== (direction === "undo" ? entry.after : entry.before)) {
      setNotice("Ảnh đã thay đổi ở nơi khác. Không thể áp dụng thao tác lịch sử này.");
      return;
    }
    if (!replaceImage(entry.id, direction === "undo" ? entry.before : entry.after, false)) return;
    setImageHistory((history) => direction === "undo"
      ? { undo: history.undo.slice(0, -1), redo: [...history.redo, entry] }
      : { undo: [...history.undo, entry], redo: history.redo.slice(0, -1) });
    selectImage(entry.id);
  };
  const selected = images.find((item) => item.id === selectedImage);
  const heroImage = images.find((item) => item.id === "hero-background")!;
  const displayedHeroImage = heroSettings.visible && overrides.value["hero-background"]
    ? heroImage
    : heroSettings.visible && template.slug === "the-eternity"
      ? { ...heroImage, src: overrides.value.hero ?? data.couple.heroImage }
      : null;
  const saveHero = (value: HeroBackground) => {
    if (presentation.save({ ...presentation.value, heroBackground: value })) setHeroHistory((history) => ({ undo: [...history.undo.slice(-49), { settings: heroSettings, override: overrides.value["hero-background"] }], redo: [] }));
  };
  const moveHeroHistory = (direction: "undo" | "redo") => {
    const previous = heroHistory[direction].at(-1);
    if (!previous) return;
    if (previous.override !== overrides.value["hero-background"]) {
      const next = { ...overrides.value };
      if (previous.override === undefined) delete next["hero-background"];
      else next["hero-background"] = previous.override;
      if (!overrides.save(next)) { setNotice("Không lưu được ảnh nền; hãy kiểm tra lại."); return; }
    }
    if (!presentation.save({ ...presentation.value, heroBackground: previous.settings })) { setNotice("Không lưu được thiết lập ảnh nền; hãy kiểm tra lại."); return; }
    const current = { settings: heroSettings, override: overrides.value["hero-background"] };
    setHeroHistory((history) => direction === "undo" ? { undo: history.undo.slice(0, -1), redo: [...history.redo, current] } : { undo: [...history.undo, current], redo: history.redo.slice(0, -1) });
  };
  const saveName = () => {
    if (name === null) return true;
    if (!nameSchema.safeParse(name).success) { setNotice("Tên thiệp cần từ 1 đến 80 ký tự."); return false; }
    if (!projectName.save(name)) { setNotice("Không lưu được tên thiệp. Kiểm tra bộ nhớ trình duyệt."); return false; }
    setName(null); setNotice("Đã lưu tên thiệp trên thiết bị."); return true;
  };
  const missingSourceAssets = async (keys: string[], client: ReturnType<typeof browserSupabase>, savedIdentity?: CloudIdentity) => {
    const images = keys.some((key) => key.startsWith("local-image:")) ? new Set(await localImageRepository.list()) : new Set<string>();
    const missing: string[] = [];
    for (const key of keys) {
      if (key.startsWith("local-image:") ? !images.has(key) : !(await localMusicRepository.get(key))) missing.push(key);
    }
    if (!missing.length || !client || !savedIdentity) return missing;
    const available = new Set<string>();
    for (let offset = 0; offset < missing.length; offset += 40) {
      const { data, error } = await client.from("invitation_asset_identities").select("asset_key,status,verified_at,object_name")
        .eq("owner_id", savedIdentity.ownerId).eq("invitation_id", savedIdentity.id).in("asset_key", missing.slice(offset, offset + 40));
      if (error || !Array.isArray(data)) throw new Error("Không kiểm tra được tệp của thiệp. Hãy thử lưu lại.", { cause: error });
      for (const row of data) {
        if (!missing.includes(row.asset_key) || row.status !== "ready" || !row.verified_at || typeof row.object_name !== "string") continue;
        const info = await client.storage.from("invitation-assets").info(row.object_name);
        if (info.error && String(info.error.status) !== "404" && String(info.error.statusCode) !== "404") throw new Error("Không kiểm tra được tệp đã đồng bộ. Hãy thử lại.", { cause: info.error });
        if (!info.error && info.data) available.add(row.asset_key);
      }
    }
    return missing.filter((key) => !available.has(key));
  };
  const performSaveInvitation = async (forPublishing = false) => {
    saving.current = true;
    setSaveStatus(forPublishing && publishingInFlight.current ? "publishing" : "saving");
    try {
      if (!saveName()) throw new Error("Không lưu được tên thiệp. Hãy kiểm tra lại.");
      const form = details.current?.querySelector<HTMLFormElement>(".editor-form");
      if (form && form.dataset.dirty === "true") {
        form.dataset.saveResult = "failed";
        form.requestSubmit();
        if (form.dataset.saveResult !== "saved") {
          chooseTool("details");
          throw new Error("Thông tin buổi lễ chưa hợp lệ hoặc không lưu được trên thiết bị.");
        }
      }
      if ([draft.readError, artwork.readError, presentation.readError, overrides.readError, projectName.readError].some(Boolean)) throw new Error("Không đọc được bản nháp trên thiết bị. Hãy kiểm tra bộ nhớ trình duyệt.");
      const key = storageId ?? template.slug;
      const read = (storageKey: string, fallback: unknown) => {
        const raw = localStorage.getItem(storageKey);
        return raw === null ? fallback : JSON.parse(raw);
      };
      const content = cloudContentSchema.parse({
        version: 1, wedding,
        draft: read(`hy:draft:${key}`, draft.value),
        artwork: read(`hy:artwork:${key}:v1`, artwork.value),
        images: read(invitationImageKey(key), overrides.value),
      });
      const theme = weddingPresentationSchema.parse(read(presentationKey(key), presentation.value));
      const title = nameSchema.parse(name ?? projectName.value);
      const savedVersion = changeVersion.current;
      const client = browserSupabase();
      const assetKeys = editorLocalAssets([content, theme]);
      if (!client) {
        const missing = await missingSourceAssets(assetKeys, null);
        setSaveStatus("local");
        setNotice(missing.length ? "Bản nháp đã lưu, nhưng thiếu ảnh hoặc nhạc. Hãy mở trên thiết bị có tệp gốc hoặc tải lại trước khi xuất bản." : "Các thiết lập được lưu trên thiết bị.");
        if (forPublishing) throw new Error("Hãy đăng nhập và lưu thiệp vào tài khoản trước khi xuất bản.");
        return false;
      }
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (!user) {
        if (authError && authError.name !== "AuthSessionMissingError") throw new Error("Không kiểm tra được tài khoản. Bản nháp vẫn lưu trên thiết bị.");
        if (cloud) throw new Error("Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để lưu vào tài khoản.");
        const missing = await missingSourceAssets(assetKeys, null);
        setSaveStatus("local");
        setNotice(missing.length ? "Bản nháp đã lưu, nhưng thiếu ảnh hoặc nhạc. Hãy mở trên thiết bị có tệp gốc hoặc tải lại trước khi xuất bản." : "Các thiết lập được lưu trên thiết bị.");
        if (forPublishing) throw new Error("Hãy đăng nhập và lưu thiệp vào tài khoản trước khi xuất bản.");
        return false;
      }
      if (identity.current && identity.current.ownerId !== user.id) throw new Error("Tài khoản đã thay đổi. Không thể lưu thiệp của tài khoản khác.");
      const mappingKey = `hy:cloud-invitation:${user.id}:${key}`;
      if (!identity.current) {
        const stored = localStorage.getItem(mappingKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed.ownerId !== user.id || !isDraftId(parsed.id) || typeof parsed.updatedAt !== "string") throw new Error("Không đọc được thông tin đồng bộ. Hãy mở thiệp từ tài khoản.");
          identity.current = parsed;
        }
      }
      const missingAssets = await missingSourceAssets(assetKeys, client, identity.current);
      if (forPublishing && missingAssets.length) throw new Error("Thiếu ảnh hoặc nhạc. Hãy mở trên thiết bị có tệp gốc hoặc tải lại trước khi xuất bản.");
      const record = { template_id: template.slug, title, content, theme_configuration: theme,
        ...(!forPublishing ? { explicitly_saved: true } : {}) };
      if (identity.current?.updatedAt === "") {
        const { data: existing, error: lookupError } = await client.from("invitations").select("id, owner_id, template_id, title, content, theme_configuration, status, updated_at, draft_revision").eq("id", identity.current.id).eq("owner_id", user.id).maybeSingle();
        if (lookupError) throw new Error("Không kiểm tra được bản lưu trước. Hãy thử lại.");
        if (existing) {
          const pendingRaw = localStorage.getItem(`${mappingKey}:pending`);
          const previous = pendingRaw ? JSON.parse(pendingRaw) : null;
          if (!previous || canonicalJson([existing.template_id, existing.title, existing.content, existing.theme_configuration]) !== canonicalJson([previous.template_id, previous.title, previous.content, previous.theme_configuration])) throw new Error("Không xác định được phiên bản đã lưu. Hãy mở lại thiệp từ tài khoản.");
          identity.current = { id: existing.id, ownerId: user.id, updatedAt: existing.updated_at, draftRevision: existing.draft_revision };
        } else {
          identity.current = undefined;
        }
      }
      let result;
      const creatingDraft = !identity.current;
      if (identity.current) {
        result = { data: await updateInvitationDraft(client, identity.current, record), error: null };
      } else {
        const existingMapping = localStorage.getItem(mappingKey);
        const id = existingMapping ? JSON.parse(existingMapping).id : crypto.randomUUID();
        const pending = { id, ownerId: user.id, updatedAt: "" };
        localStorage.setItem(`${mappingKey}:pending`, JSON.stringify(record));
        localStorage.setItem(mappingKey, JSON.stringify(pending));
        identity.current = pending;
        result = await client.from("invitations").insert({ ...record, explicitly_saved: !forPublishing, id, owner_id: user.id, local_draft_id: isDraftId(key) ? key : null }).select("id, updated_at, draft_revision").single();
      }
      if (result.error) throw new Error(creatingDraft
        ? "Không thể tạo bản nháp trong tài khoản. Bản trên thiết bị vẫn còn; hãy thử lại."
        : "Không thể cập nhật bản nháp trong tài khoản. Bản trên thiết bị vẫn còn; hãy thử lại.");
      if (!result.data || typeof result.data.draft_revision !== "string") throw new Error("Máy chủ chưa trả về phiên bản lưu thiệp hợp lệ. Hãy kiểm tra migration; bản nháp trên thiết bị vẫn được giữ.");
      invalidateInvitationDashboard(user.id);
      const savedEditorRevision = canonicalJson([template.slug, title, content.draft, content.artwork, theme, content.images]);
      identity.current = { id: result.data.id, ownerId: user.id, updatedAt: result.data.updated_at, draftRevision: result.data.draft_revision, editorRevision: savedEditorRevision };
      setMediaIdentity({ id: result.data.id, ownerId: user.id });
      setPublishingInvitationId(result.data.id);
      localStorage.setItem(mappingKey, JSON.stringify(identity.current));
      localStorage.removeItem(`${mappingKey}:pending`);
      const changed = savedVersion !== changeVersion.current;
      syncedVersion.current = savedVersion;
      setSavedChangeCount(savedVersion);
      setSavedEditorRevision(savedEditorRevision);
      setSaveConflict(false);
      await refreshPublication(result.data.id);
      if (!publishingInFlight.current) setSaveStatus(changed ? "unsynced" : "saved");
      setNotice(missingAssets.length ? "Bản nháp đã lưu, nhưng thiếu ảnh hoặc nhạc. Hãy mở trên thiết bị có tệp gốc hoặc tải lại trước khi xuất bản." : changed ? "Đã lưu phiên bản trước; thiệp vừa thay đổi, hãy lưu lại." : "Đã lưu vào tài khoản.");
      if (changed && forPublishing) throw new Error("Thiệp vừa thay đổi trong lúc lưu. Hãy lưu lại rồi thử xuất bản.");
      return changed ? false : { ...identity.current };
    } catch (failure) {
      if (failure instanceof InvitationSaveError && failure.code === "revision_mismatch") {
        setSaveConflict(true);
        setPublishingInvitationId(identity.current?.id);
      }
      setSaveStatus("error");
      setNotice(failure instanceof Error ? failure.message : "Không thể lưu. Bản nháp vẫn còn trên thiết bị.");
      if (forPublishing) throw failure instanceof Error ? failure : new Error("Không thể lưu bản nháp trước khi xuất bản.");
      return false;
    } finally { saving.current = false; }
  };
  useLayoutEffect(() => { latestSave.current = performSaveInvitation; });
  const saveInvitation = async (forPublishing = false) => {
    if (publishingInFlight.current && !forPublishing) {
      setNotice("Thiệp đang được xuất bản. Hãy đợi cập nhật hoàn tất trước khi lưu tiếp.");
      return false;
    }
    while (activeSave.current) await activeSave.current;
    const pending = latestSave.current(forPublishing);
    activeSave.current = pending;
    try { return await pending; }
    finally { if (activeSave.current === pending) activeSave.current = null; }
  };
  const uploadSavedInvitationAssets = async (expectedUpdatedAt?: string) => {
    const identityValue = identity.current;
    const client = browserSupabase();
      if (!client || !identityValue) {
          throw new Error(
              "Hãy lưu thiệp vào tài khoản trước khi xuất bản."
          );
      }

      const {
          data: { user },
          error: authError,
      } = await client.auth.getUser();

      if (
          authError ||
          !user ||
          identityValue.ownerId !== user.id ||
          (cloud && cloud.ownerId !== user.id)
      ) {
          throw new Error(
              "Bạn không có quyền xuất bản thiệp này."
          );
      }
    const { data: row, error } = await client.from("invitations").select("id, owner_id, template_id, title, content, theme_configuration, updated_at").eq("id", identityValue.id).eq("owner_id", identityValue.ownerId).maybeSingle();
    if (error || !row) throw new Error("Không đọc được bản nháp đã lưu. Hãy lưu lại rồi thử xuất bản.");
    if (expectedUpdatedAt && row.updated_at !== expectedUpdatedAt) throw new Error("Thiệp đã thay đổi ở nơi khác. Hãy mở lại và lưu trước khi thanh toán.");
    const pathMap: Record<string, string> = {};
    const localAssets = new Set<string>();
    const findAssets = (value: unknown) => {
      if (typeof value === "string" && /^(?:local-image|local):[0-9a-f-]{36}$/.test(value)) localAssets.add(value);
      else if (Array.isArray(value)) value.forEach(findAssets);
      else if (value && typeof value === "object") Object.values(value).forEach(findAssets);
    };
    findAssets(row.content);
    findAssets(row.theme_configuration);
    try {
      const localImages = [...localAssets].some((id) => id.startsWith("local-image:"))
        ? new Set(await localImageRepository.list()) : new Set<string>();
      await measureCheckoutStep("editor.asset-upload", () => forEachCheckoutAsset([...localAssets], async (assetId) => {
        if (assetId.startsWith("local-image:")) {
          if (!localImages.has(assetId)) {
            pathMap[assetId] = await verifiedRemoteAsset(client, identityValue, assetId);
            return;
          }
          const blob = await localImageRepository.read(assetId);
          pathMap[assetId] = await uploadInvitationImage(client, identityValue.ownerId, identityValue.id, assetId, blob, {
            onProgress: (percent) => setNotice(`Đang tải ảnh lên... ${Object.keys(pathMap).length}/${localAssets.size} ảnh/tệp hoàn tất · ${percent}% ảnh hiện tại`),
          });
        } else {
          const local = await localMusicRepository.get(assetId);
          if (!local) {
            pathMap[assetId] = await verifiedRemoteAsset(client, identityValue, assetId);
            return;
          }
          if (local.track.rightsConfirmed !== true && local.track.license !== "Người tải lên xác nhận có quyền sử dụng") throw new Error("Hãy xác nhận quyền sử dụng và tải lại tệp nhạc.");
          pathMap[assetId] = await uploadInvitationMusic(client, identityValue.ownerId, identityValue.id, assetId, local.blob);
        }
      }));
      setSyncFailure(null);
    } catch (failure) {
      setNotice("");
      setSyncFailure({ key: mediaKeys, message: failure instanceof Error ? failure.message : "Không đồng bộ được ảnh hoặc nhạc. Hãy thử lại." });
      throw failure;
    } finally { setMediaCheckRevision((value) => value + 1); }
    return { invitationId: identityValue.id, assetMap: pathMap };
  };
  const verifiedRemoteAsset = async (client: NonNullable<ReturnType<typeof browserSupabase>>, savedIdentity: CloudIdentity, assetId: string) => {
    const { data, error } = await client.from("invitation_asset_identities").select("object_name,status,verified_at")
      .eq("owner_id", savedIdentity.ownerId).eq("invitation_id", savedIdentity.id).eq("asset_key", assetId).maybeSingle();
    if (error) throw new Error("Không kiểm tra được tệp đã đồng bộ. Hãy thử lại.", { cause: error });
    if (!data || data.status !== "ready" || !data.verified_at || typeof data.object_name !== "string") throw new Error("Thiếu ảnh hoặc nhạc. Hãy mở trên thiết bị có tệp gốc hoặc tải lại trước khi xuất bản.");
    const info = await client.storage.from("invitation-assets").info(data.object_name);
    if (info.error && String(info.error.status) !== "404" && String(info.error.statusCode) !== "404") throw new Error("Không kiểm tra được tệp đã đồng bộ. Hãy thử lại.", { cause: info.error });
    if (info.error || !info.data) throw new Error("Thiếu ảnh hoặc nhạc. Hãy mở trên thiết bị có tệp gốc hoặc tải lại trước khi xuất bản.");
    return data.object_name;
  };
  const retryAssetSync = async () => {
    if (retryingSync || publishingInFlight.current || activeSave.current || !identity.current) return;
    setRetryingSync(true);
    try {
      await uploadSavedInvitationAssets(identity.current.updatedAt);
      setNotice("Đã đồng bộ ảnh và nhạc của bản nháp đã lưu.");
    } catch (error) {
      setNotice("");
      setSyncFailure({ key: mediaKeys, message: error instanceof Error ? error.message : "Không đồng bộ được ảnh hoặc nhạc. Hãy thử lại." });
    } finally { setRetryingSync(false); }
  };
  const checkoutInvitation = async (plan: PaymentPlanKey, slug: string, onStage: (stage: CheckoutStage) => void, resumeOnly = false, bilingual = false) => {
    if (!resumeOnly) {
      const giftError = giftPublicationError({ template_id: template.slug, content: { wedding: legacyData }, theme_configuration: presentation.value });
      if (giftError) throw new Error(giftError);
      onStage("saving");
      const unchanged = !activeSave.current && identity.current?.editorRevision === editorRevision
        && syncedVersion.current === changeVersion.current
        && !details.current?.querySelector('.editor-form[data-dirty="true"]');
      if (!unchanged && !(await measureCheckoutStep("editor.save-draft", () => saveInvitation(true)))) throw new Error("Không thể lưu thiệp trước khi chuẩn bị thanh toán.");
    }
    if (!identity.current) throw new Error("Hãy mở thiệp đã lưu trong tài khoản để kiểm tra đơn.");
    const expectedUpdatedAt = identity.current.updatedAt;
    const savedVersion = syncedVersion.current;
    const assertUnchanged = () => {
      if (changeVersion.current !== savedVersion || identity.current?.updatedAt !== expectedUpdatedAt
        || details.current?.querySelector('.editor-form[data-dirty="true"]')) {
        throw new Error("Thiệp vừa thay đổi. Hãy lưu lại trước khi chuẩn bị thanh toán.");
      }
    };
    publishingInFlight.current = true;
    try {
      return await beginPublicationCheckout({
        invitationId: identity.current.id, plan, slug, expectedUpdatedAt, resumeOnly, bilingual,
        onStage: (stage) => { if (!resumeOnly && (stage === "preparing" || stage === "creating")) assertUnchanged(); onStage(stage); },
        uploadAssets: async () => { assertUnchanged(); const assets = await uploadSavedInvitationAssets(expectedUpdatedAt); assertUnchanged(); return assets.assetMap; },
      });
    } finally { publishingInFlight.current = false; }
  };
  const republishInvitation = async (slug: string): Promise<RepublicationResult> => {
    if (publishingInFlight.current) throw new Error("Thiệp đang được xuất bản.");
    publishingInFlight.current = true;
    setSaveStatus("publishing");
    try {
      const savedIdentity = await saveInvitation(true);
      if (!savedIdentity) throw new Error("Không thể lưu bản nháp trước khi xuất bản lại.");
      const savedVersion = syncedVersion.current;
      setSaveStatus("publishing");
      const { invitationId, assetMap } = await uploadSavedInvitationAssets(savedIdentity.updatedAt);
      if (changeVersion.current !== savedVersion) throw new Error("Thiệp vừa thay đổi. Hãy lưu lại trước khi xuất bản.");
      const response = await fetch(`/api/invitations/${invitationId}/republish`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, assetMap, expectedUpdatedAt: savedIdentity.updatedAt, expectedDraftRevision: savedIdentity.draftRevision }),
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        if (body && typeof body === "object" && "code" in body && body.code === "revision_mismatch") setSaveConflict(true);
        const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : "Không thể xuất bản lại. Bản công khai trước vẫn được giữ nguyên.";
        throw new Error(message);
      }
      const result = republicationResultSchema.parse(body);
      invalidateInvitationDashboard(savedIdentity.ownerId);
      identity.current = { ...savedIdentity, updatedAt: result.updatedAt, draftRevision: result.draftRevision };
      localStorage.setItem(`hy:cloud-invitation:${savedIdentity.ownerId}:${storageId ?? template.slug}`, JSON.stringify(identity.current));
      setPublication((previous) => previous ? { ...previous, status: "published", slug: result.slug,
        updatedAt: result.updatedAt, draftRevision: result.draftRevision, publishedRevision: result.publishedRevision } : previous);
      setNotice("Đã cập nhật thiệp cưới. Gói đã mua và ngày hết hạn giữ nguyên.");
      setSaveStatus(syncedVersion.current === changeVersion.current ? "saved" : "unsynced");
      return result;
    } catch (failure) {
      if (failure instanceof InvitationSaveError && failure.code === "revision_mismatch") setSaveConflict(true);
      setSaveStatus("error");
      throw failure;
    } finally {
      publishingInFlight.current = false;
    }
  };
  /** Commits pending inputs to local storage; returns false when something could not be preserved. */
  const flushLocalDraft = () => {
    if (name !== null && name !== projectName.value && !saveName()) return false;
    const form = details.current?.querySelector<HTMLFormElement>(".editor-form");
    if (form?.dataset.dirty === "true") {
      form.dataset.saveResult = "failed";
      form.requestSubmit();
      if (form.dataset.saveResult !== "saved") return false;
    }
    return true;
  };
  const leaveRisk = () => {
    if (saving.current || publishingInFlight.current) return "Thiệp đang được lưu hoặc xuất bản. Rời trang lúc này có thể làm gián đoạn và mất thay đổi.";
    if (!flushLocalDraft()) return "Một số thay đổi chưa hợp lệ nên chưa được lưu trên thiết bị và sẽ bị mất.";
    // Cloud sessions edit a temporary device copy that is replaced by the account version on reopen.
    if (cloud && syncedVersion.current !== changeVersion.current) return "Thiệp có thay đổi chưa lưu vào tài khoản và sẽ bị mất khi mở lại.";
    return null;
  };
  const leaveRiskRef = useRef(leaveRisk);
  useLayoutEffect(() => { leaveRiskRef.current = leaveRisk; });
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!leaveRiskRef.current()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);
  const beforeNavigate = () => {
    const risk = leaveRisk();
    if (risk && !window.confirm(`${risk}\n\nBạn vẫn muốn rời khỏi trình chỉnh sửa?`)) return false;
    suspendAllMusic();
    return true;
  };
  const guardLink = (event: ReactMouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!beforeNavigate()) event.preventDefault();
  };
  const openPublish = () => {
    if (!saveName()) return;
    if (!flushLocalDraft()) { chooseTool("details"); setNotice("Thông tin chưa hợp lệ hoặc không lưu được trên thiết bị."); return; }
    const error = publishingValidationError(draft.value, [draft.error, artwork.error, presentation.error, projectName.error], name);
    if (error) {
      setNotice(error);
      return;
    }
    setPublishingInvitationId(identity.current?.id ?? cloud?.id);
    setLegacyUpdate(false);
    setPublishingSelection(undefined);
    setPublishing(true);
  };
  const publishClickInFlight = useRef(false);
  const resumeStarted = useRef(false);
  const loadPublicationChoices = async () => {
    const state = await refreshPublication();
    const invitationId = identity.current?.id ?? cloud?.id;
    if (!invitationId) { setHasPublications(false); return; }
    const response = await fetch(`/api/invitations/${invitationId}/publications`, { cache: "no-store" });
    if (!response.ok) throw new Error("Không tải được các thiệp đã xuất bản.");
    const result: unknown = await response.json();
    if (!result || typeof result !== "object" || !("invitationId" in result) || result.invitationId !== invitationId
      || !("publications" in result) || !Array.isArray(result.publications)) throw new Error("Không tải được các thiệp đã xuất bản.");
    setHasPublications(result.publications.length > 0 || state?.status === "published");
  };
  useEffect(() => {
    if (!cloud || !storageId) return;
    try {
      localStorage.setItem(`hy:cloud-recovery:${storageId}`, JSON.stringify({ id: cloud.id, ownerId: cloud.ownerId, updatedAt: identity.current?.updatedAt ?? cloud.updatedAt }));
    } catch {
      const timer = window.setTimeout(() => setNotice("Không thể lưu thông tin khôi phục thiệp trên thiết bị."), 0);
      return () => window.clearTimeout(timer);
    }
  }, [cloud, storageId, saveStatus]);
  const resumePublish = useRef<() => Promise<void>>(async () => {});
  const resumeActions = useRef({ save: () => saveInvitation(true), load: loadPublicationChoices, open: openPublish });
  useLayoutEffect(() => {
    resumeActions.current = { save: () => saveInvitation(true), load: loadPublicationChoices, open: openPublish };
    resumePublish.current = async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          if (!(await resumeActions.current.save())) return;
          break;
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "Thiệp vừa thay đổi trong lúc lưu. Hãy lưu lại rồi thử xuất bản." || attempt >= 2) throw error;
          await new Promise((resolve) => window.setTimeout(resolve, 100));
        }
      }
      const url = new URL(window.location.href);
      url.searchParams.delete("publish");
      url.searchParams.delete("localDraft");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      await resumeActions.current.load();
      resumeActions.current.open();
    };
  });
  useEffect(() => {
    if (initialEditorState === "pending" || account.status === "loading" || resumeStarted.current) return;
    if (new URL(window.location.href).searchParams.get("publish") !== "1") return;
    if (account.status !== "user") {
      if (account.status === "error") {
        const timer = window.setTimeout(() => setNotice("Không kiểm tra được tài khoản. Hãy thử xuất bản lại."), 0);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    resumeStarted.current = true;
    void resumePublish.current().catch((error: unknown) => {
      setNotice(error instanceof Error ? error.message : "Không thể chuẩn bị bản nháp để xuất bản.");
    });
  }, [account.status, initialEditorState]);
  const requestPublish = async () => {
    if (publishClickInFlight.current) return;
    publishClickInFlight.current = true;
    try {
      const session = await publishSession();
      if (session === "error") {
        setNotice("Không kiểm tra được tài khoản. Hãy thử lại.");
      } else if (session === "guest") {
        if (!flushLocalDraft() || [draft.error, artwork.error, presentation.error, overrides.error, projectName.error].some(Boolean)) {
          setNotice("Không lưu được bản nháp trên thiết bị. Hãy kiểm tra lại trước khi đăng nhập.");
          return;
        }
        if (cloud && storageId) {
          try {
            localStorage.setItem(`hy:cloud-recovery:${storageId}`, JSON.stringify({ id: cloud.id, ownerId: cloud.ownerId, updatedAt: identity.current?.updatedAt ?? cloud.updatedAt }));
          } catch {
            setNotice("Không thể lưu thông tin khôi phục thiệp trên thiết bị.");
            return;
          }
        }
        const editor = new URL(window.location.href);
        if (cloud && storageId) editor.searchParams.set("localDraft", storageId);
        suspendAllMusic();
        router.push(publishLoginUrl(`${editor.pathname}${editor.search}${editor.hash}`));
      } else {
        try {
          const missing = await missingSourceAssets(editorLocalAssets([wedding, draft.value, artwork.value, overrides.value, presentation.value]), browserSupabase(), identity.current);
          if (missing.length) throw new Error("Thiếu ảnh hoặc nhạc. Hãy mở trên thiết bị có tệp gốc hoặc tải lại trước khi xuất bản.");
          await loadPublicationChoices();
          openPublish();
        }
        catch (error) { setNotice(error instanceof Error ? error.message : "Không tải được trạng thái xuất bản."); }
      }
    } finally { publishClickInFlight.current = false; }
  };
  if (initialEditorState === "pending") return <main className="route-state" role="status"><T text={"Đang mở bản nháp…"} /></main>;
  return <main id="main-content" className="storefront editor-app" onChangeCapture={(event) => { if (!(event.target instanceof Element) || !event.target.closest(".publishing-dialog, .image-adjustment")) markChanged(); }}>
    <header className="editor-topbar">
      <Link href={`/templates/${template.slug}`} className="editor-back" aria-label={t("Về chi tiết mẫu")} onClick={guardLink}><ArrowLeft size={18} /></Link>
      <Link href="/" className="editor-brand" aria-label={t("Cardora — trang chủ")} onClick={guardLink}><Logo /></Link>
      <label className="editor-project-name"><span className="sr-only"><T text={"Tên thiệp"} /></span><input value={name ?? (!projectName.hasStoredValue && locale === "en" ? `Wedding invitation ${template.name}` : projectName.value)} maxLength={80} onChange={(event) => setName(event.target.value)} onBlur={saveName} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
      <span className="editor-save-hint" role="status" data-status={saveStatus} title={t(saveStatusText[saveStatus].detail)}>{t(saveStatusText[saveStatus].label)}</span>
      {mediaResult?.key === mediaCheckKey && mediaResult.status === "pending" && <span className="editor-media-pending" role="status">{t("Tệp đang chờ đồng bộ")}</span>}
      <div className="editor-top-actions">
        <HeaderLanguageSwitcher editor />
        <div className="editor-secondary-actions">
          <button type="button" className="editor-plain-button" aria-label={t("Lưu bản nháp")} disabled={saveStatus === "saving" || saveStatus === "publishing"} onClick={() => void saveInvitation()}><T text={"Lưu bản nháp"} /></button>
          {publication?.status === "published" && publication.paid && !publication.expired && <button type="button" className="editor-plain-button editor-republication-button" aria-label={t("Cập nhật thiệp cưới")}
            disabled={saveStatus === "publishing"} onClick={() => void requestPublish()}><T text={"Cập nhật thiệp cưới"} /></button>}
          <EditorAccountMenu returnTo={returnTo} beforeNavigate={beforeNavigate} />
        </div>
        <Link href={demoHref} target="_blank" aria-label={t("Xem trước")} className="editor-preview-button" onClick={(event) => { if (!flushLocalDraft()) { event.preventDefault(); chooseTool("details"); setNotice("Thông tin chưa hợp lệ hoặc không lưu được trên thiết bị."); } }}><Eye size={17} /> <span><T text={"Xem trước"} /></span></Link>
        <MinimumPlanIndicator result={minimumPlan} selectedPlan={publishing && publishingSelection?.requirementsKey === requirementsKey ? publishingSelection.plan : undefined}
          bilingual={publishing && publishingSelection?.requirementsKey === requirementsKey && publishingSelection.bilingual} />
        <button type="button" className="editor-publish-button" title={hasLocalChanges ? t("Có thay đổi mới chưa lưu vào tài khoản. Bản nháp vẫn được giữ trên thiết bị.") : undefined} disabled={publicationLoading || saveStatus === "publishing"}
          onClick={() => void requestPublish()}>{t(saveStatus === "publishing" ? "Đang xuất bản..." : "Xuất bản")}</button>
        <details className="editor-mobile-more" onKeyDown={(event) => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}><summary aria-label={t("Thao tác khác")}><MoreHorizontal size={20} /></summary><div>
          <button type="button" disabled={saveStatus === "saving" || saveStatus === "publishing"} onClick={(event) => { event.currentTarget.closest("details")!.open = false; void saveInvitation(); }}><T text={"Lưu bản nháp"} /></button>
          {publication?.status === "published" && publication.paid && !publication.expired && <button type="button" disabled={saveStatus === "publishing"} onClick={(event) => { event.currentTarget.closest("details")!.open = false; void requestPublish(); }}><T text={"Cập nhật thiệp cưới"} /></button>}
          <EditorAccountMenu returnTo={returnTo} beforeNavigate={beforeNavigate} />
        </div></details>
      </div>
    </header>
    {mediaResult?.key === mediaCheckKey && mediaResult.status === "error" && mediaIdentity !== "error" && dismissedMediaError !== mediaCheckKey && <div className="editor-notice" role="alert">
      <span>{t("Không kiểm tra được trạng thái đồng bộ ảnh và nhạc.")}</span>
      <button type="button" className="editor-notice-retry" onClick={() => setMediaCheckRevision((value) => value + 1)}>{t("Thử lại")}</button>
      <button type="button" aria-label={t("Đóng thông báo")} onClick={() => setDismissedMediaError(mediaCheckKey)}>×</button>
    </div>}
    {syncFailure?.key === mediaKeys && <div className="editor-notice" role="alert">
      <span>{t(syncFailure.message)}</span>
      <button type="button" className="editor-notice-retry" disabled={retryingSync} onClick={() => void retryAssetSync()}>{t("Thử lại")}</button>
      <button type="button" aria-label={t("Đóng thông báo")} onClick={() => setSyncFailure(null)}>×</button>
    </div>}
    {saveConflict && <div className="publishing-notice" role="alert"><T text={"Bản nháp có thay đổi từ phiên khác. Bản trên thiết bị chưa bị ghi đè."} />
      <a className="text-link" href={`/editor/cloud/${publishingInvitationId ?? cloud?.id ?? ""}`} target="_blank" rel="noopener noreferrer"><T text={"Mở bản tài khoản trong tab mới để đối chiếu"} /></a>
    </div>}
    <div className="editor-workarea">
      <nav className="editor-toolrail" aria-label={t("Công cụ thiết kế")}>{tools.map(({ id, label, icon: Icon }, index) => <button className={index > 3 ? "editor-secondary-tool" : undefined} key={id} type="button" aria-pressed={tool === id && isPanelOpen} onClick={() => { chooseTool(id); if (!mobileViewport && id === "cover") navigateSection("hero"); if (!mobileViewport && id === "details") navigateSection("couple"); if (id === "animation") window.dispatchEvent(new Event("hy-effects-navigation")); }}><Icon size={20} strokeWidth={1.6} /><span>{t(label)}</span></button>)}<button type="button" className="editor-more-tools" aria-expanded={moreTools} aria-label={t("Thêm công cụ")} onClick={() => setMoreTools(!moreTools)}><MoreHorizontal size={20} /><span><T text={"Thêm"} /></span></button></nav>
      {moreTools && <div className="editor-more-tools-menu" aria-label={t("Công cụ khác")}>{tools.slice(4).map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => { chooseTool(id); if (id === "animation") window.dispatchEvent(new Event("hy-effects-navigation")); }}><Icon size={18} />{t(label)}</button>)}</div>}
      <aside className={`editor-toolpanel${isPanelOpen ? "" : " is-collapsed"}`} data-sheet={sheetSize} aria-label={t("Bảng công cụ")}>
        <div className="editor-sheet-handle" onPointerDown={(event) => { dragStart.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerUp={(event) => { if (dragStart.current === null) return; const delta = event.clientY - dragStart.current; dragStart.current = null; if (Math.abs(delta) < 30) return; const sizes = ["collapsed", "medium", "expanded"] as const; setSheetSize(sizes[Math.max(0, Math.min(2, sizes.indexOf(sheetSize) + (delta < 0 ? 1 : -1)))]); setPanelOpen(true); }} onPointerCancel={() => { dragStart.current = null; }}><span /></div>
        <div className="editor-panel-heading"><div><span><T text={"Công cụ"} /></span><h2>{t(tools.find((item) => item.id === tool)?.label ?? "")}</h2></div><div className="editor-sheet-actions"><button type="button" aria-label={t("Mở rộng bảng công cụ")} onClick={() => { setPanelOpen(true); setSheetSize(sheetSize === "collapsed" ? "medium" : "expanded"); }}><ChevronUp size={20} /></button><button type="button" aria-label={t("Thu gọn bảng công cụ")} onClick={() => mobileViewport ? setSheetSize(sheetSize === "expanded" ? "medium" : "collapsed") : setPanelOpen(false)}><ChevronLeft size={20} /></button><button type="button" aria-label={t("Đóng bảng công cụ")} onClick={() => { setPanelOpen(false); setSheetSize("collapsed"); }}><X size={20} /></button></div></div>
        <div ref={panelContent} className="editor-panel-content">
          {tool === "cover" && <><ThemeSwatches template={template} value={resolved.resolvedThemeVariant} resolved={resolved.invitationTheme} detail onColorChange={(accent) => {
            if (presentation.value.themeVariant && presentation.value.themeVariant !== "original" && !presentation.save({ ...presentation.value, themeVariant: "original" })) { setNotice("Không lưu được bảng màu. Hãy kiểm tra bộ nhớ trình duyệt."); return; }
            if (!draft.save({ ...draft.value, accent })) setNotice("Không lưu được màu thiệp. Hãy kiểm tra bộ nhớ trình duyệt.");
          }} onChange={(themeVariant) => {
            if (!presentation.save({ ...presentation.value, themeVariant })) { setNotice("Không lưu được bảng màu. Hãy kiểm tra bộ nhớ trình duyệt."); return; }
            if (!draft.save({ ...draft.value, accent: template.theme.accent })) setNotice("Không lưu được màu thiệp. Hãy kiểm tra bộ nhớ trình duyệt.");
          }} />{artwork.value && <div><p className="form-hint"><T text={"Trang bìa tùy chỉnh cũ được giữ trong bản nháp. Chuyển sang trang bìa của mẫu để chỉnh ảnh nền."} /></p><button className="text-link" onClick={() => presentation.save({ ...presentation.value, useTemplateHero: !presentation.value.useTemplateHero })}>{presentation.value.useTemplateHero ? "Dùng lại trang bìa cũ" : "Dùng trang bìa của mẫu"}</button></div>}<HeroBackgroundSettings value={heroSettings} image={displayedHeroImage} themeColor={resolved.themeTokens.primary} onChange={saveHero} onUpload={() => openImageFile("hero-background")} onRestore={() => { if (replaceImage("hero-background", heroImage.defaultSrc)) saveHero(heroBackgroundDefaults(template.slug)); }} onUndo={() => moveHeroHistory("undo")} onRedo={() => moveHeroHistory("redo")} canUndo={heroHistory.undo.length > 0} canRedo={heroHistory.redo.length > 0} /></>}
          <div ref={details} hidden={tool !== "details"}><WeddingEditor template={template} initialWedding={initialEditorWedding} storageId={storageId} liveDraft={liveDraft} onDraftChange={setLiveDraft} onNavigate={navigateSection} active={tool === "details"} contentLocale={contentLocale} /></div>
          <div hidden={tool === "cover" || tool === "details"}><WeddingDocumentSettings template={template} storageId={storageId} initialWedding={data} activeTab={settingsTab} previewFrame={frame} onReplay={replayInvitation} onNavigate={navigateSection} onSelectImage={(id) => selectImage(`gallery:${id}`, true)} liveDraft={liveDraft} savedDraft={draft.value} onDraftChange={setLiveDraft} active={tool !== "cover" && tool !== "details"} contentLocale={contentLocale} /></div>
        </div>
      </aside>
      {!isPanelOpen && <button className="editor-expand-panel" type="button" onClick={() => setPanelOpen(true)} aria-label={t("Mở bảng công cụ")}><ChevronLeft size={18} /></button>}
      <section className="editor-canvas" aria-label={t("Bản thiết kế thiệp")}>
        <div className="editor-canvas-bar"><div><Layers3 size={16} /> {t(tool === "cover" ? "Thiết kế trang bìa" : "Thiệp hoàn chỉnh")} <span>· {template.name}</span></div><div className="editor-device-switch" role="group" aria-label={t("Kích thước xem trước")}><button aria-label={t("Điện thoại")} aria-pressed={mode === "mobile"} onClick={() => setMode("mobile")}><Smartphone size={16} /><span><T text={"Điện thoại"} /></span></button><button aria-label={t("Máy tính")} aria-pressed={mode === "desktop"} onClick={() => setMode("desktop")}><Monitor size={16} /><span><T text={"Máy tính"} /></span></button></div></div>
        <div className="editor-canvas-scroll" ref={canvasScroll} onClick={() => setSelection(null)}>
          <div className="editor-preview-stage">
            <div className={`editor-preview-frame ${mode}`} style={{ width: canvasWidth * previewScale, height: (preview.height || 150) * previewScale }}>
              <iframe key={revision} ref={frame} src={editorPreview} allow="autoplay" title={t("Xem trước hiệu ứng thiệp đang chỉnh sửa")} style={{ width: canvasWidth, height: preview.height || undefined, transform: `scale(${previewScale})`, transformOrigin: "top left" }} />
            </div>
          </div>
        </div>
        <div className="editor-canvas-controls" role="group" aria-label={t("Thu phóng bản xem trước")}><button onClick={replayInvitation} aria-label={t("Mở lại thiệp từ đầu")}>↻</button><button onClick={() => setZoom(Math.max(25, effectiveZoom - 25))} disabled={effectiveZoom <= 25} aria-label={t("Thu nhỏ")}>−</button><button onClick={() => setZoom(100)} aria-label={t("Đặt lại thu phóng")}>{effectiveZoom}%</button><button onClick={() => setZoom(Math.min(200, effectiveZoom + 25))} disabled={effectiveZoom >= Math.min(200, fitZoom)} aria-label={t("Phóng to")}>+</button><button onClick={() => setZoom(fitZoom)}><T text={"Vừa màn hình"} /></button></div>
        <div className={`editor-quick-panel${quickOpen ? " is-open" : ""}`}><button className="editor-quick-toggle" aria-expanded={quickOpen} onClick={() => setQuickOpen(!quickOpen)}><ImageIcon size={17} /> <T text={"Thay ảnh nhanh"} /> <span>{images.length} <T text={"ảnh"} /></span><ChevronDown size={16} /></button><div hidden={!quickOpen}><QuickImages images={images} selectedId={selectedImage} onSelect={(id) => selectImage(id, true)} onReplace={replaceImage} /></div></div>
      </section>
      <aside className={`editor-inspector${selectedText ? " is-text-editing" : ""}`} aria-label={t("Thông tin thiệp")}>{selectedText ? <><button className="text-panel-close" aria-label={t("Đóng chỉnh sửa văn bản")} onClick={() => setSelection(null)}>×</button><TextEditorPanel selection={selectedText} override={presentation.value.textElements?.[selectedText.id] ?? {}} error={textEditor.error} onContent={textEditor.content} onStyle={textEditor.style} onAnimation={textEditor.animation} onReset={textEditor.reset} onUndo={textEditor.undo} onRedo={textEditor.redo} canUndo={textEditor.canUndo} canRedo={textEditor.canRedo} /></> : selected && (tool === "gallery" || (tool === "cover" && selected.id === "hero-background")) ? <><h2><T text={"Thuộc tính ảnh"} /></h2><p className="editor-inspector-intro">{selected.section} · {selected.alt}</p><ModulePhoto key={selected.src} image={selected} /><button className="button" onClick={() => openImageFile(selected.id)}>{selected.id === "hero-background" ? t("Thay ảnh nền") : t("Đổi ảnh")}</button><button className="text-link" disabled={selected.src === selected.defaultSrc} onClick={() => replaceImage(selected.id, selected.defaultSrc)}><T text={"Khôi phục ảnh mặc định"} /></button>{tool === "gallery" && <div><button className="text-link" disabled={imageHistory.undo.length === 0} onClick={() => moveImageHistory("undo")}><T text={"Hoàn tác"} /></button><button className="text-link" disabled={imageHistory.redo.length === 0} onClick={() => moveImageHistory("redo")}><T text={"Làm lại"} /></button></div>}<p className="form-hint"><T text={"Khung ảnh và hiệu ứng hiện tại được giữ nguyên."} /></p></> : <><h2><T text={"Thiệp của bạn"} /></h2><p className="editor-inspector-intro"><T text={"Mọi thay đổi được lưu riêng trên trình duyệt này."} /></p><details open><summary><T text={"Thông tin chung"} /></summary><dl><div><dt><T text={"Mẫu"} /></dt><dd>{template.name}</dd></div><div><dt><T text={"Danh mục"} /></dt><dd>{template.category}</dd></div><div><dt><T text={"Trạng thái"} /></dt><dd><T text={"Bản nháp trên thiết bị"} /></dd></div><div><dt><T text={"Cặp đôi"} /></dt><dd>{data.couple.groom.name} &amp; {data.couple.bride.name}</dd></div></dl><button className="text-link" onClick={() => chooseTool("details")}><T text={"Chỉnh sửa thông tin"} /></button></details><details><summary><T text={"Kiểm tra thiệp"} /></summary><p>{draft.error || presentation.error || artwork.error || projectName.error || overrides.error || "Thông tin mẫu đã sẵn sàng để xem trước. Hãy kiểm tra tên, ngày cưới và địa điểm trước khi chia sẻ."}</p></details><details><summary><T text={"Xem trước và xuất bản"} /></summary><p><T text={"Bản xem trước chỉ hoạt động trên thiết bị này. Tính năng xuất bản chưa mở."} /></p></details></>}</aside>
    </div>
    {adjustment && <ImageAdjustment key={adjustment.image.id} target={adjustment} onCancel={() => setAdjustment(null)} onReplace={() => { const id = adjustment.image.id; setAdjustment(null); openImageFile(id); }} onApply={(transform) => presentation.save({ ...presentation.value, imageTransforms: { ...presentation.value.imageTransforms, [adjustment.image.id]: transform } })} />}
    {notice && <div className="editor-notice" role={saveStatus === "error" ? "alert" : "status"}><span>{t(notice)}</span><button aria-label={t("Đóng thông báo")} onClick={() => setNotice("")}>×</button></div>}
    <div className="editor-image-upload-status"><ImageUploadQueue queue={imageUploads} /></div>
    <input ref={fileInput} className="sr-only" type="file" accept={IMAGE_ACCEPT} aria-label={t("Đổi ảnh đã chọn")} onChange={(event) => {
      const file = event.target.files?.[0];
      const id = replacementTarget.current;
      event.target.value = "";
      if (!file || !id) return;
      void imageUploads.upload([file], (_, src) => {
        return replaceCurrent.current(id, src);
      });
    }} />
    {publishing && (legacyUpdate && publication?.status === "published" && publication.paid
      ? <RepublishingDialog publication={publication} onPublish={republishInvitation} onClose={() => setPublishing(false)} />
      : <PublishingDialog independent hasPublications={hasPublications} onLegacyUpdate={publication?.status === "published" && publication.paid && !publication.expired ? () => setLegacyUpdate(true) : undefined}
        requirements={minimumPlan} onPlanChange={onPublishingPlanChange} brideName={data.couple.bride.name} groomName={data.couple.groom.name} invitationId={publishingInvitationId} localDraftKey={storageId ?? template.slug} onCheckout={checkoutInvitation}
        onPublished={() => { invalidateInvitationDashboard(identity.current?.ownerId); setHasPublications(true);
          window.dispatchEvent(new CustomEvent("cardora:publications-updated", { detail: identity.current?.id }));
          void refreshPublication(undefined, true).catch((error) => setNotice(error instanceof Error ? error.message : "Không tải được trạng thái xuất bản.")); }}
        onClose={() => setPublishing(false)} />)}
  </main>;
}
