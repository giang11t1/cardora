import { Suspense } from "react";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { serverSupabase } from "@/lib/supabase/server";
import { PublicWeddingInvitation } from "@/components/wedding/PublicWeddingInvitation";
import { z } from "zod";
import { cloudContentSchema } from "@/lib/cloud-invitation";
import { weddingPresentationSchema } from "@/lib/wedding-document";
import { InvitationLoading, InvitationUnavailable } from "@/components/i18n/InvitationUnavailable";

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
  const row = data as { status?: unknown; publication_id?: unknown; legacy?: unknown; template_id?: unknown; snapshot?: unknown; bilingual?: unknown; plan?: unknown };
  if (row.status === "expired") {
    return <InvitationUnavailable expired />;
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
  if (row.legacy === false && typeof row.publication_id !== "string") notFound();
  const assets = new Map([...storagePaths].map((path) => {
    const query = new URLSearchParams({ path });
    if (typeof row.publication_id === "string") query.set("publication_id", row.publication_id);
    return [path, `/api/public-invitation-asset?${query}`];
  }));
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
  return <PublicWeddingInvitation
    templateId={row.template_id}
    publicationSlug={slug}
    snapshot={parsed.data}
    bilingual={row.bilingual === true}
    publicationId={typeof row.publication_id === "string" ? row.publication_id : undefined}
    legacy={row.legacy !== false}
    plan={row.plan === "premium" || row.plan === "luxury" ? row.plan : "basic"}
  />;
}

export default function PublishedWeddingPage({ params }: { params: Promise<{ slug: string }> }) {
  return <Suspense fallback={<InvitationLoading />}><PublishedWeddingInvitation params={params} /></Suspense>;
}
