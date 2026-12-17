import { Suspense } from "react";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { serverSupabase } from "@/lib/supabase/server";
import { PublicWeddingInvitation } from "@/components/wedding/PublicWeddingInvitation";
import { z } from "zod";
import { cloudContentSchema } from "@/lib/cloud-invitation";
import { weddingPresentationSchema } from "@/lib/wedding-document";

async function PublishedWeddingInvitation({ params }: { params: Promise<{ slug: string }> }) {
  await io();
  const { slug } = await params;
  const client = await serverSupabase();
    if (!client) {
        console.error("[PublicInvitation] Supabase client unavailable", {
            slug,
        });

        notFound();
    }
  const { data, error } = await client.rpc("get_published_invitation", { candidate: slug });
    if (error || !data || typeof data !== "object") {
        console.error("[PublicInvitation] RPC failed", {
            slug,
            errorCode: error?.code,
            errorMessage: error?.message,
            hasData: Boolean(data),
            dataType: typeof data,
        });

        notFound();
    }
  const row = data as { status?: unknown; template_id?: unknown; snapshot?: unknown };
  if (row.status === "expired") {
    return <main id="main-content" className="route-state"><h1>Thiệp mời đã hết thời hạn hiển thị</h1><p>Cảm ơn bạn đã ghé thăm. Vui lòng liên hệ chủ thiệp để biết thêm thông tin.</p></main>;
  }
  const snapshot = row.snapshot;
    if (
        typeof row.template_id !== "string" ||
        !snapshot ||
        typeof snapshot !== "object"
    ) {
        console.error("[PublicInvitation] Invalid RPC structure", {
            slug,
            templateId: row.template_id,
            status: row.status,
            hasSnapshot: Boolean(snapshot),
            snapshotType: typeof snapshot,
            responseKeys: Object.keys(data),
        });

        notFound();
    }
  const storagePaths = new Set<string>();
  const findPaths = (value: unknown) => {
    if (typeof value === "string" && value.startsWith("storage://")) storagePaths.add(value.slice(10));
    else if (Array.isArray(value)) value.forEach(findPaths);
    else if (value && typeof value === "object") Object.values(value).forEach(findPaths);
  };
  findPaths(snapshot);
  const assets = new Map([...storagePaths].map((path) => [path, `/api/public-invitation-asset?path=${encodeURIComponent(path)}`]));
  const hydrate = (value: unknown): unknown => {
    if (typeof value === "string" && value.startsWith("storage://")) return assets.get(value.slice(10)) ?? "";
    if (Array.isArray(value)) return value.map(hydrate);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, hydrate(child)]));
    return value;
  };
  const parsed = z.object({ version: z.literal(1), title: z.string().max(200), content: cloudContentSchema, theme_configuration: weddingPresentationSchema }).safeParse(hydrate(snapshot));
    if (!parsed.success) {
        console.error(
            "[PublicInvitation] Snapshot validation failed",
            {
                slug,
                templateId: row.template_id,
                issues: parsed.error.issues.map((issue) => ({
                    path: issue.path.join("."),
                    code: issue.code,
                })),
            }
        );

        notFound();
    }
  return <PublicWeddingInvitation templateId={row.template_id} snapshot={parsed.data} />;
}

export default function PublishedWeddingPage({ params }: { params: Promise<{ slug: string }> }) {
  return <Suspense fallback={<main className="route-state" role="status">Đang mở thiệp…</main>}><PublishedWeddingInvitation params={params} /></Suspense>;
}
