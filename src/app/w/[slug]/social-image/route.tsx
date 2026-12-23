import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { adminSupabase } from "@/lib/supabase/admin";
import { serverSupabase } from "@/lib/supabase/server";
import { isPublicInvitationAssetUrl } from "@/lib/wedding-modules";
import { publicShareData, publishedRow } from "@/lib/public-invitation-sharing";

const headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
const maxCoverBytes = 10 * 1024 * 1024;

async function normalizedImage(bytes: Buffer): Promise<string> {
  const image = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize(580, 630, { fit: "cover" }).jpeg({ quality: 85 }).toBuffer();
  return `data:image/jpeg;base64,${image.toString("base64")}`;
}

async function coverImage(cover: string | undefined, fallback: string): Promise<string> {
  if (cover && isPublicInvitationAssetUrl(cover)) {
    const query = new URL(cover, "https://cardora.invalid").searchParams;
    const path = query.get("path")!;
    const publicationId = query.get("publication_id");
    const client = await serverSupabase();
    const admin = adminSupabase();
    if (client && admin && /\.(jpg|png|webp)$/.test(path)) {
      const { data: allowed, error } = publicationId
        ? await client.rpc("is_publication_public_asset", { target_publication: publicationId, object_name: path })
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
    }
  }
  const image = cover && /^\/images\/[\w-]+\.(jpg|jpeg|png|webp)$/.test(cover) ? cover : fallback;
  try {
    return await normalizedImage(await readFile(join(process.cwd(), "public", image)));
  } catch (error) {
    if (image === fallback) throw error;
    console.error("[social preview] local cover unavailable", error);
    return normalizedImage(await readFile(join(process.cwd(), "public", fallback)));
  }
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
  let cover: string;
  try {
    cover = await coverImage(share.cover, share.template.image);
  } catch (error) {
    console.error("[social preview] template cover unavailable", error);
    return new Response(null, { status: 503, headers });
  }
  const displayTitle = share.title.length > 90 ? `${share.title.slice(0, 87)}…` : share.title;
  const displayNames = share.names.length > 100 ? `${share.names.slice(0, 97)}…` : share.names;
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", backgroundColor: share.colors.coverBackground }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={cover} alt="" width="580" height="630" style={{ width: 580, height: 630, objectFit: "cover" }} />
      <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "center", padding: "60px", color: share.colors.coverText }}>
        <div style={{ width: 72, height: 4, backgroundColor: share.colors.coverDecorative, marginBottom: 36 }} />
        <div style={{ fontSize: 28, lineHeight: 1.3, marginBottom: 24 }}>{displayTitle}</div>
        <div style={{ fontSize: share.names.length > 50 ? 40 : 58, lineHeight: 1.2, overflowWrap: "break-word" }}>{displayNames}</div>
        <div style={{ fontSize: 30, marginTop: 32, color: share.colors.coverDecorative }}>{share.date}</div>
      </div>
    </div>,
    { width: 1200, height: 630, headers },
  );
}
