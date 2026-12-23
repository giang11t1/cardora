"use client";

import { z } from "zod";
import { browserSupabase } from "@/lib/supabase/browser";
import { lifecycleSchema, type InvitationLifecycle } from "@/lib/invitation-lifecycle";
import { dashboardPublicationSchema, type DashboardPublication } from "@/lib/invitation-dashboard-publications";

const businessLinkSchema = z.object({ invitation_id: z.string().uuid() });
export const invitationDashboardSchema = z.object({
  id: z.string().uuid(), title: z.string(), template_id: z.string(),
  status: z.enum(["draft", "published"]), wedding_slug: z.string().nullable(),
  explicitly_saved: z.boolean(),
  updated_at: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  created_at: z.string().refine((value) => Number.isFinite(Date.parse(value))).optional(),
  partner_invitations: z.union([businessLinkSchema, z.array(businessLinkSchema).max(1), z.null()])
    .transform((value) => value === null ? [] : Array.isArray(value) ? value : [value]).optional(),
  content: z.object({
    images: z.record(z.string(), z.string()).catch({}).optional(), artwork: z.object({ photo: z.string() }).nullish().catch(undefined),
    draft: z.object({ groomName: z.unknown().optional(), brideName: z.unknown().optional() }).nullish().catch(undefined),
    wedding: z.object({ couple: z.object({ groom: z.object({ name: z.unknown().optional() }).nullish(), bride: z.object({ name: z.unknown().optional() }).nullish() }).nullish() }).nullish().catch(undefined),
  }).passthrough().nullish().catch(undefined),
  theme_configuration: z.object({ heroBackground: z.object({ visible: z.boolean().optional() }).nullish() }).passthrough().nullish().catch(undefined),
}).superRefine((invitation, context) => {
  if (Array.isArray(invitation.partner_invitations) && invitation.partner_invitations.some((link) => link.invitation_id !== invitation.id)) {
    context.addIssue({ code: "custom", path: ["partner_invitations"], message: "Business link does not match invitation." });
  }
});

export type DashboardInvitation = z.infer<typeof invitationDashboardSchema>;
type DashboardData = { items: DashboardInvitation[]; lifecycle: InvitationLifecycle[]; publications: DashboardPublication[]; serverTime: number; receivedAt: number };
type DashboardView = { filter: "all" | "draft" | "published" | "expired"; search: string; sort: "updated" | "created" | "name"; scrollY: number };
type Cache = { ownerId: string; data: DashboardData | null; view: DashboardView; dirty: boolean; revision: number; request: Promise<void> | null };
let cache: Cache | null = null;
let listening = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function dashboardCache(ownerId: string): Cache {
  if (!cache || cache.ownerId !== ownerId) {
    cache = { ownerId, data: null, dirty: true, revision: 0, request: null, view: { filter: "all", search: "", sort: "updated", scrollY: 0 } };
  }
  return cache;
}

export function invalidateInvitationDashboard(ownerId?: string) {
  if (cache && (!ownerId || cache.ownerId === ownerId)) {
    cache.dirty = true;
    cache.revision++;
    notify();
  }
}

export function updateDashboardInvitation(ownerId: string, id: string, change: { title: string; updatedAt: string } | null) {
  const entry = currentDashboardCache(ownerId);
  if (!entry?.data) return;
  entry.data = {
    ...entry.data,
    items: change
      ? entry.data.items.map((item) => item.id === id ? { ...item, title: change.title, updated_at: change.updatedAt } : item)
      : entry.data.items.filter((item) => item.id !== id),
    lifecycle: change ? entry.data.lifecycle : entry.data.lifecycle.filter((item) => item.invitationId !== id),
    publications: change ? entry.data.publications : entry.data.publications.filter((item) => item.invitation_id !== id),
  };
  invalidateInvitationDashboard(ownerId);
}

export function subscribeDashboard(listener: () => void) {
  listeners.add(listener);
  if (!listening) {
    const client = browserSupabase();
    if (client) {
      listening = true;
      client.auth.onAuthStateChange((_event, session) => {
        if (cache && session?.user.id !== cache.ownerId) {
          cache = null;
          notify();
        }
      });
    }
  }
  return () => { listeners.delete(listener); };
}

export async function refreshInvitationDashboard(entry: Cache): Promise<void> {
  while (cache === entry && entry.dirty) {
    if (entry.request) {
      await entry.request;
      continue;
    }
    const revision = entry.revision;
    const request = (async () => {
      const client = browserSupabase();
      if (!client) throw new Error("Dịch vụ tài khoản chưa được cấu hình.");
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (cache === entry && (user && user.id !== entry.ownerId || !user && (!authError || authError.name === "AuthSessionMissingError" || authError.status === 401 || authError.status === 403))) {
        cache = null;
        notify();
      }
      if (authError || user?.id !== entry.ownerId) throw new Error("Phiên đăng nhập đã thay đổi. Hãy đăng nhập lại.");
      const [{ data, error }, response] = await Promise.all([
        client.from("invitations")
          .select("id, title, template_id, status, wedding_slug, explicitly_saved, updated_at, created_at, content, theme_configuration, partner_invitations(invitation_id)")
          .eq("owner_id", entry.ownerId).order("updated_at", { ascending: false }),
        fetch("/api/invitations/lifecycle", { cache: "no-store" }),
      ]);
      if (error) throw new Error("Không tải được danh sách thiệp. Hãy thử lại.");
      const parsed = z.array(invitationDashboardSchema).safeParse(data);
      if (!parsed.success) {
        console.error("[invitation dashboard] invalid records", parsed.error.issues.map(({ path, code }) => ({ path, code })));
        throw new Error("Dữ liệu thiệp không hợp lệ. Hãy liên hệ hỗ trợ.");
      }
      if (!response.ok) {
        if ((response.status === 401 || response.status === 403) && cache === entry) { cache = null; notify(); }
        throw new Error("Không tải được thông tin gói thiệp. Hãy thử lại.");
      }
      const lifecycle = z.object({ serverTime: z.number().finite(), invitations: z.array(lifecycleSchema), publications: z.array(dashboardPublicationSchema) }).safeParse(await response.json());
      if (!lifecycle.success || parsed.data.some((item) => !lifecycle.data.invitations.some((itemLifecycle) => itemLifecycle.invitationId === item.id))
        || lifecycle.data.publications.some((item) => !parsed.data.some((invitation) => invitation.id === item.invitation_id))) throw new Error("Thông tin gói thiệp không hợp lệ. Hãy tải lại.");
      if (cache === entry && revision === entry.revision) {
        entry.data = { items: parsed.data, lifecycle: lifecycle.data.invitations, publications: lifecycle.data.publications, serverTime: lifecycle.data.serverTime, receivedAt: performance.now() };
        entry.dirty = false;
        notify();
      }
    })();
    entry.request = request;
    try { await request; } finally { if (entry.request === request) entry.request = null; }
  }
}

export function currentDashboardCache(ownerId: string) {
  return cache?.ownerId === ownerId ? cache : null;
}
