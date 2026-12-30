import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicWeddingInvitation } from "@/components/wedding/PublicWeddingInvitation";
import { InvitationLoading, InvitationUnavailable } from "@/components/i18n/InvitationUnavailable";
import { siteOrigin } from "@/lib/site-metadata";
import { hydrateSnapshot, publicShareData, publishedRow, snapshotSchema } from "@/lib/public-invitation-sharing";
import { ReunionExperience } from "@/components/reunion/ReunionExperience";
import { getTemplate } from "@/lib/catalog";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { data, error, unavailable } = await publishedRow(slug);
  const share = error ? null : publicShareData(data);
  if (!share) {
    console.warn("[social metadata] publication unavailable", { code: error?.code, unavailable: !!unavailable });
    return { robots: { index: false, follow: false } };
  }
  const title = share.names;
  const description = `${share.names} — ${share.date}. ${share.bilingual ? "Trân trọng kính mời bạn chung vui. You are warmly invited to celebrate with us." : "Trân trọng kính mời bạn chung vui."}`;
  const url = new URL(`/w/${encodeURIComponent(slug)}`, siteOrigin).href;
  const image = new URL(`/w/${encodeURIComponent(slug)}/social-image?v=${share.version}`, siteOrigin).href;
  return {
    title,
    robots: { index: false, follow: false },
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Cardora", url, title, description, images: [{ url: image, secureUrl: image, type: "image/jpeg", width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

async function PublishedWeddingInvitation({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { data, error, unavailable } = await publishedRow(slug);
    if (unavailable) {
        console.error("[PublicInvitation] Supabase client unavailable", {
            slug,
        });

        notFound();
    }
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
  if (row.legacy === false && typeof row.publication_id !== "string") notFound();
  const parsed = snapshotSchema.safeParse(hydrateSnapshot(snapshot, row.publication_id));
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
  if ("reunion" in parsed.data.content) {
    if (row.template_id !== "the-reunion" || !getTemplate(row.template_id)) notFound();
    return <ReunionExperience content={parsed.data.content.reunion} theme={parsed.data.theme_configuration} published />;
  }
  if (row.template_id === "the-reunion") notFound();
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
