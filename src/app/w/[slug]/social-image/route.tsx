import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { adminSupabase } from "@/lib/supabase/admin";
import { serverSupabase } from "@/lib/supabase/server";
import { isPublicInvitationAssetUrl } from "@/lib/wedding-modules";
import { publicShareData, publishedRow } from "@/lib/public-invitation-sharing";

const headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
const maxCoverBytes = 10 * 1024 * 1024;

async function normalizedImage(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate().resize(1200, 630, { fit: "cover", position: sharp.strategy.attention })
    .jpeg({ quality: 80, mozjpeg: true }).toBuffer();
}

async function coverImage(cover: string | undefined, fallback: string, publicationId: unknown): Promise<Buffer> {
  let asset = cover && isPublicInvitationAssetUrl(cover) ? cover : undefined;
  if (cover && !asset && /^https?:\/\//.test(cover) && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const signed = new URL(cover);
    const match = /^\/storage\/v1\/object\/sign\/invitation-assets\/([0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|png|webp))$/.exec(signed.pathname);
    if (signed.origin === new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin && match && signed.searchParams.has("token")) {
      const query = new URLSearchParams({ path: match[1] });
      if (typeof publicationId === "string") query.set("publication_id", publicationId);
      const candidate = `/api/public-invitation-asset?${query}`;
      if (isPublicInvitationAssetUrl(candidate)) asset = candidate;
    }
  }
  if (asset) {
    const query = new URL(asset, "https://cardora.invalid").searchParams;
    const path = query.get("path")!;
    const assetPublicationId = query.get("publication_id");
    if (typeof publicationId === "string" && assetPublicationId !== publicationId) throw new Error("Cover publication does not match.");
    const client = await serverSupabase();
    const admin = adminSupabase();
    if (client && admin && /\.(jpg|png|webp)$/.test(path)) {
      const { data: allowed, error } = assetPublicationId
        ? await client.rpc("is_publication_public_asset", { target_publication: assetPublicationId, object_name: path })
        : await client.rpc("is_published_invitation_asset", { object_name: path });
      if (error) console.error("[social preview] cover authorization failed", { code: error.code });
      if (!error && allowed === true) {
        const { data, error: downloadError } = await admin.storage.from("invitation-assets").download(path);
        if (downloadError) console.error("[social preview] cover download failed", { status: downloadError.status });
        if (data && data.size <= maxCoverBytes && /^image\/(jpeg|png|webp)$/.test(data.type)) {
          try {
            return await normalizedImage(Buffer.from(await data.arrayBuffer()));
          } catch (error) {
            console.error("[social preview] invalid cover image", error);
          }
        }
      }
      throw new Error("Published cover unavailable or unauthorized.");
    }
  }
  if (cover && !/^\/images\/[\w-]+\.(jpg|jpeg|png|webp)$/.test(cover)) throw new Error("Unsupported published cover.");
  return normalizedImage(await readFile(join(process.cwd(), "public", cover || fallback)));
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { data, error, unavailable } = await publishedRow(slug);
  if (error || unavailable) {
    console.error("[social preview] publication lookup failed", { code: error?.code, unavailable });
    return new Response(null, { status: 503, headers });
  }
  const share = publicShareData(data);
  if (!share || new URL(request.url).searchParams.get("v") !== share.version) return new Response(null, { status: 404, headers });
  let cover: Buffer;
  try {
    cover = await coverImage(share.cover, share.template.image, share.publicationId);
  } catch (error) {
    console.error("[social preview] cover unavailable", error);
    return new Response(null, { status: 503, headers });
  }
  return new Response(new Uint8Array(cover), { headers: { ...headers, "Content-Type": "image/jpeg" } });
}
