import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { publicationStateSchema } from "@/lib/invitation-publication";
import { canonicalJson, categoryAwareCloudRowSchema as cloudRowSchema } from "@/lib/cloud-invitation";
import { resolveEffectiveInvitation } from "@/lib/effective-invitation";

const headers = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(_request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const client = await serverSupabase();
  if (!client) return Response.json({ error: "Không thể kết nối tài khoản." }, { status: 503, headers });
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return Response.json({ error: "Hãy đăng nhập lại." }, { status: 401, headers });
  const { invitationId } = await params;
  if (!z.string().uuid().safeParse(invitationId).success) return Response.json({ error: "Không tìm thấy thiệp." }, { status: 404, headers });
  const admin = adminSupabase();
  if (!admin) return Response.json({ error: "Không tải được thông tin gói thiệp." }, { status: 503, headers });
  const [invitation, entitlement] = await Promise.all([
    client.from("invitations").select("id, owner_id, template_id, title, content, theme_configuration, status, wedding_slug, updated_at, draft_revision, published_revision")
      .eq("id", invitationId).eq("owner_id", user.id).maybeSingle(),
    admin.from("invitation_publication_entitlements").select("package_id, status, expires_at")
      .eq("invitation_id", invitationId).eq("owner_id", user.id).eq("source", "payment").is("publication_id", null).maybeSingle(),
  ]);
  if (invitation.error || entitlement.error) {
    console.error("[publication state] Read failed", { code: invitation.error?.code ?? entitlement.error?.code });
    return Response.json({ error: "Không tải được trạng thái xuất bản. Hãy thử lại." }, { status: 503, headers });
  }
  if (!invitation.data) return Response.json({ error: "Không tìm thấy thiệp." }, { status: 404, headers });
  let publishedRevision = invitation.data.published_revision;
  if (entitlement.data && invitation.data.status === "published" && publishedRevision
    && publishedRevision !== invitation.data.draft_revision) {
    const { data: preparations, error } = await admin.from("payment_preparations")
      .select("content_snapshot,payment_orders!inner(status,fulfillment_status)")
      .eq("user_id", user.id).eq("invitation_id", invitationId)
      .eq("payment_orders.status", "paid").eq("payment_orders.fulfillment_status", "completed");
    if (error) {
      console.error("[publication state] Payment revision read failed", { code: error.code });
      return Response.json({ error: "Không kiểm tra được phiên bản đã xuất bản." }, { status: 503, headers });
    }
    const current = cloudRowSchema.safeParse(invitation.data);
    for (const preparation of preparations ?? []) {
      const original = cloudRowSchema.safeParse(preparation.content_snapshot);
      if (current.success && original.success && original.data.updated_at === publishedRevision
        && canonicalJson([current.data.template_id, current.data.title, resolveEffectiveInvitation(current.data).content, current.data.theme_configuration])
          === canonicalJson([original.data.template_id, original.data.title, original.data.content, original.data.theme_configuration])) {
        // Older publications did not store a draft revision. Exact equality to
        // their protected payment snapshot proves the current draft is clean.
        publishedRevision = invitation.data.draft_revision;
        break;
      }
    }
  }
  const plan = z.enum(["basic", "premium", "luxury"]).safeParse(entitlement.data?.package_id);
  let bilingual = false;
  if (plan.success && plan.data === "luxury" && entitlement.data?.status === "active"
    && Number.isFinite(Date.parse(entitlement.data.expires_at)) && Date.parse(entitlement.data.expires_at) > Date.now()) {
    const orders = await admin.from("payment_orders").select("id")
      .eq("user_id", user.id).eq("invitation_id", invitationId).eq("wedding_slug", invitation.data.wedding_slug).eq("plan_key", "luxury")
      .eq("status", "paid").eq("fulfillment_status", "completed").not("paid_at", "is", null).not("fulfilled_at", "is", null).limit(1);
    if (orders.error) {
      console.error("[publication state] Bilingual entitlement verification failed", { code: orders.error.code });
      return Response.json({ error: "Không kiểm tra được quyền sử dụng ngôn ngữ thiệp." }, { status: 503, headers });
    }
    bilingual = !!orders.data?.length;
  }
  const parsed = publicationStateSchema.safeParse({
    invitationId, status: invitation.data.status, slug: invitation.data.wedding_slug,
    updatedAt: invitation.data.updated_at, draftRevision: invitation.data.draft_revision,
    publishedRevision, plan: plan.success ? plan.data : null,
    expiresAt: entitlement.data?.expires_at ?? null, paid: !!entitlement.data, bilingual,
    expired: !!entitlement.data && (entitlement.data.status !== "active" || !plan.success
      || !Number.isFinite(Date.parse(entitlement.data.expires_at)) || Date.parse(entitlement.data.expires_at) <= Date.now()),
  });
  if (!parsed.success) {
    console.error("[publication state] Invalid publication data");
    return Response.json({ error: "Trạng thái xuất bản không hợp lệ." }, { status: 503, headers });
  }
  return Response.json(parsed.data, { headers });
}
