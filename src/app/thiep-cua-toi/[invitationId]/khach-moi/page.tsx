import { Suspense } from "react";
import { z } from "zod";
import { SiteShell } from "@/components/site-shell";
import { GuestDashboard } from "@/components/invitations/GuestDashboard";
import { requireUser } from "@/lib/supabase/require-user";
import { serverSupabase } from "@/lib/supabase/server";
import { AccountLayout } from "@/components/auth/AccountLayout";
import { invitationDisplayName } from "@/lib/invitation-display";
import { T } from "@/components/i18n/LocaleProvider";

async function Guests({ id }: { id: string }) {
  const user = await requireUser(`/thiep-cua-toi/${id}/khach-moi`);
  const client = await serverSupabase();
  if (!client || !z.string().uuid().safeParse(id).success) return <main className="route-state"><p role="alert"><T text="Không tìm thấy thiệp." /></p></main>;
  const { data, error } = await client.from("invitations").select("id, owner_id, title, content, theme_configuration, wedding_slug, status").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (error || !data || data.owner_id !== user.id) return <main className="route-state"><p role="alert"><T text="Không tìm thấy thiệp hoặc không thể đọc dữ liệu." /></p></main>;
  const namesSchema = z.object({
    draft: z.object({ groomName: z.unknown().optional(), brideName: z.unknown().optional() }).nullish().catch(undefined),
    wedding: z.object({ couple: z.object({ groom: z.object({ name: z.unknown().optional() }).nullish(), bride: z.object({ name: z.unknown().optional() }).nullish() }).nullish().catch(undefined) }).nullish().catch(undefined),
  });
  const schema = z.object({
    id: z.string().uuid(), title: z.string(),
    content: namesSchema.extend({
      wedding: z.object({ events: z.array(z.object({ id: z.string().min(1).max(80), title: z.string().min(1) })), couple: z.object({ groom: z.object({ name: z.unknown().optional() }).nullish(), bride: z.object({ name: z.unknown().optional() }).nullish() }).nullish().catch(undefined) }),
    }),
    theme_configuration: z.object({ weddingEvents: z.array(z.object({ id: z.string().min(1).max(80), title: z.string().min(1) })).optional() }),
  });
  const parsed = schema.safeParse(data);
  if (!parsed.success) return <main className="route-state"><p role="alert"><T text="Không đọc được danh sách sự kiện của thiệp. Hãy lưu lại thiệp trong trình chỉnh sửa." /></p></main>;
  const { data: invitations } = await client.from("invitations").select("id, title, content").eq("owner_id", user.id).order("updated_at", { ascending: false });
  const names = z.array(z.object({ id: z.string(), title: z.string(), content: namesSchema.nullish().catch(undefined) })).safeParse(invitations);
  return <GuestDashboard invitationId={id} ownerId={user.id} title={invitationDisplayName(parsed.data.content, parsed.data.title)} slug={data.status === "published" && typeof data.wedding_slug === "string" ? data.wedding_slug : null} invitations={names.success ? names.data.map((item) => ({ id: item.id, title: invitationDisplayName(item.content, item.title) })) : []} />;
}

async function GuestPageContent({ params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = await params;
  return <Guests id={invitationId} />;
}
export default function GuestPage({ params }: { params: Promise<{ invitationId: string }> }) {
  return <SiteShell><Suspense fallback={<main className="route-state" role="status"><T text="Đang tải khách mời…" /></main>}><AccountLayout><GuestPageContent params={params} /></AccountLayout></Suspense></SiteShell>;
}
