import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { ImageResponse } from "next/og";
import { adminSupabase } from "@/lib/supabase/admin";
import { serverSupabase } from "@/lib/supabase/server";
import { isPublicInvitationAssetUrl } from "@/lib/wedding-modules";
import { publicShareData, publishedRow } from "@/lib/public-invitation-sharing";
import { contrastRatio } from "@/lib/template-themes";

const headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
const maxCoverBytes = 10 * 1024 * 1024;
const fallbackImage = "public/images/social/cardora-homepage-v2.jpg";

async function normalizedImage(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate().resize(600, 630, { fit: "contain", background: "#f6f1e9" })
    .jpeg({ quality: 85, mozjpeg: true }).toBuffer();
}

async function coverImage(cover: string, publicationId: unknown): Promise<Buffer | null> {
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
    if (assetPublicationId !== (typeof publicationId === "string" ? publicationId : null)) {
      console.warn("[social preview] cover publication does not match");
      return null;
    }
    const client = await serverSupabase();
    const admin = adminSupabase();
    if (!client || !admin) {
      console.error("[social preview] cover service unavailable");
      return null;
    }
    if (client && admin && /\.(jpg|png|webp)$/.test(path)) {
      const { data: allowed, error } = assetPublicationId
        ? await client.rpc("is_publication_public_asset", { target_publication: assetPublicationId, object_name: path })
        : await client.rpc("is_published_invitation_asset", { object_name: path });
      if (error) console.error("[social preview] cover authorization failed", { code: error.code });
      if (!error && allowed !== true) return null;
      if (!error && allowed === true) {
        const { data, error: downloadError } = await admin.storage.from("invitation-assets").download(path);
        if (downloadError && (String(downloadError.status) === "404" || String(downloadError.statusCode) === "404")) return null;
        if (downloadError) console.error("[social preview] cover download failed", { status: downloadError.status });
        if (data && data.size <= maxCoverBytes) {
          try {
            return await normalizedImage(Buffer.from(await data.arrayBuffer()));
          } catch (error) {
            console.error("[social preview] invalid cover image", { code: error instanceof Error ? error.name : "unknown" });
            return null;
          }
        }
        if (!downloadError) return null;
      }
      return null;
    }
  }
  if (!/^\/images\/(?:[\w-]+\/)*[\w-]+\.(jpg|jpeg|png|webp)$/.test(cover) && cover !== "/brand/cardora-social-v2.png") {
    console.warn("[social preview] unsupported image reference");
    return null;
  }
  try {
    return await normalizedImage(await readFile(join(process.cwd(), "public", cover)));
  } catch (error) {
    console.error("[social preview] local image unavailable", { code: error instanceof Error ? error.name : "unknown" });
    return null;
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
  if (!share || new URL(request.url).searchParams.get("v") !== share.version) {
    console.warn("[social preview] publication unavailable or stale revision");
    return new Response(null, { status: 404, headers });
  }
  let cover: Buffer | null = null;
  try {
    for (const [index, candidate] of share.candidates.entries()) {
      try {
        cover = await coverImage(candidate, share.publicationId);
      } catch (error) {
        console.error("[social preview] image candidate failed", { index, code: error instanceof Error ? error.name : "unknown" });
      }
      if (cover && index > 0) console.warn("[social preview] using fallback image", { index });
      if (cover) break;
    }
    if (!cover) throw new Error("No usable social preview image.");
    const font = await readFile(join(process.cwd(), "src/assets/social/CormorantGaramond-Medium.ttf"));
    const size = (name: string) => name.length > 45 ? 27 : name.length > 30 ? 34 : name.length > 20 ? 43 : 54;
    const background = share.colors.background;
    const text = contrastRatio(share.colors.text, background) >= 4.5 ? share.colors.text : contrastRatio("#ffffff", background) >= 4.5 ? "#ffffff" : "#1b1716";
    const accent = contrastRatio(share.colors.accent, background) >= 3 ? share.colors.accent : text;
    const image = new ImageResponse(
      <div style={{ display: "flex", width: "100%", height: "100%", background, color: text, fontFamily: "Cormorant" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/jpeg;base64,${cover.toString("base64")}`} width={600} height={630} alt="" />
        <div style={{ display: "flex", width: 600, height: 630, padding: "42px 45px", flexDirection: "column", justifyContent: "center", alignItems: "center", textAlign: "center", borderLeft: `5px solid ${share.colors.accent}` }}>
          <div style={{ fontSize: 24, marginBottom: 22 }}>Trân trọng kính mời</div>
          <div style={{ display: "flex", width: "100%", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1.15 }}>
            <div style={{ width: "100%", fontSize: size(share.groom), wordBreak: "break-word" }}>{share.groom}</div>
            <div style={{ fontSize: 40, color: accent, margin: "8px 0" }}>&amp;</div>
            <div style={{ width: "100%", fontSize: size(share.bride), wordBreak: "break-word" }}>{share.bride}</div>
          </div>
          <div style={{ fontSize: 29, marginTop: 24 }}>{share.date}</div>
        </div>
      </div>,
      { width: 1200, height: 630, fonts: [{ name: "Cormorant", data: font, weight: 500, style: "normal" }] },
    );
    const jpeg = await sharp(Buffer.from(await image.arrayBuffer())).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
    return new Response(new Uint8Array(jpeg), { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch (error) {
    console.error("[social preview] image generation failed; using banner", { code: error instanceof Error ? error.name : "unknown" });
    try {
      const banner = await readFile(join(process.cwd(), fallbackImage));
      return new Response(new Uint8Array(banner), { headers: { ...headers, "Content-Type": "image/jpeg" } });
    } catch (fallbackError) {
      console.error("[social preview] fallback banner unavailable", { code: fallbackError instanceof Error ? fallbackError.name : "unknown" });
      return new Response(null, { status: 503, headers });
    }
  }
}
