import { Suspense } from "react";
import { requireUser } from "@/lib/supabase/require-user";
import { serverSupabase } from "@/lib/supabase/server";
import { isDraftId } from "@/lib/wedding-drafts";
import { CloudEditorLoader } from "@/components/atelier/CloudEditorLoader";

async function CloudEditor({ id }: { id: string }) {
  const user = await requireUser(`/editor/cloud/${id}`);
  const client = await serverSupabase();
  if (!client || !isDraftId(id)) return <main className="route-state"><p role="alert">Không mở được thiệp.</p></main>;
  const { data, error } = await client.from("invitations").select("id, owner_id, template_id, title, content, theme_configuration, updated_at, draft_revision").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (error || !data || data.owner_id !== user.id) return <main className="route-state"><p role="alert">Không tìm thấy thiệp hoặc không thể đọc dữ liệu. Hãy quay lại Thiệp của tôi.</p></main>;
  return <CloudEditorLoader raw={data} />;
}

async function CloudEditorPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CloudEditor id={id} />;
}
export default function CloudEditorPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<main className="route-state" role="status">Đang mở thiệp…</main>}><CloudEditorPageContent params={params} /></Suspense>;
}
