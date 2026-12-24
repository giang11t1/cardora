"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { z } from "zod";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { localeLanguage } from "@/lib/i18n/translate";
import { publicationAllowsGuestManagement } from "@/lib/guest-publication-selection";
import { publicSiteOrigin } from "@/lib/site-metadata";

export const dashboardPublicationSchema = z.object({
  id: z.string().uuid(),
  invitation_id: z.string().uuid(),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  bride_name: z.string().nullable(),
  groom_name: z.string().nullable(),
  status: z.enum(["published", "unpublished"]),
  legacy: z.boolean(),
  published_at: z.string(),
  expires_at: z.string().nullable(),
  entitlement: z.object({
    plan: z.enum(["basic", "premium", "luxury"]),
    status: z.string(),
    expiresAt: z.string(),
  }).nullable(),
  published_snapshot: z.object({
    content: z.object({
      images: z.record(z.string(), z.string()).optional(),
      artwork: z.object({ photo: z.string().optional() }).nullish(),
    }).passthrough(),
    theme_configuration: z.object({
      heroBackground: z.object({ visible: z.boolean().optional() }).nullish(),
    }).passthrough(),
  }).passthrough(),
}).passthrough();

export type DashboardPublication = z.infer<typeof dashboardPublicationSchema>;

export function PublicationStats({ invitationId, publicationId }: { invitationId: string; publicationId: string }) {
  const { t } = useAppLocale();
  const [statistics, setStatistics] = useState<{ totalResponses: number; attendingGuests: number } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const query = new URLSearchParams({ publicationId });
        const response = await fetch(`/api/invitations/${invitationId}/rsvps?${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const result = z.object({
          publication: z.object({ id: z.literal(publicationId) }),
          statistics: z.object({ totalResponses: z.number().int().nonnegative(), attendingGuests: z.number().int().nonnegative() }),
        }).parse(await response.json());
        if (!controller.signal.aborted) setStatistics(result.statistics);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => controller.abort();
  }, [invitationId, publicationId]);
  return <div className="publication-stats" role={error ? "alert" : "status"}>{error ? t("Không tải được thống kê khách mời.") : statistics
    ? <><span>{t("Tổng phản hồi")} <strong>{statistics.totalResponses}</strong></span><span>{t("Tổng số người dự kiến tham dự")} <strong>{statistics.attendingGuests}</strong></span></>
    : t("Đang tải phản hồi…")}</div>;
}

function coverSource(publication: DashboardPublication) {
  const { content, theme_configuration: theme } = publication.published_snapshot;
  const image = (theme.heroBackground?.visible !== false ? content.images?.["hero-background"] : undefined)
    || content.images?.cover || content.images?.hero || content.artwork?.photo;
  if (!image) return null;
  if (/^\/images\/[\w-]+\.(jpg|jpeg|png|webp)$/.test(image)) return image;
  if (!/^storage:\/\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(image)) return null;
  return `/api/public-invitation-asset?${new URLSearchParams({ path: image.slice(10), publication_id: publication.id })}`;
}

export function PublicationList({ invitationId, now }: { invitationId: string; now: number }) {
  const { t, locale } = useAppLocale();
  const [publications, setPublications] = useState<DashboardPublication[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const refresh = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === invitationId) setAttempt((value) => value + 1);
    };
    window.addEventListener("cardora:publications-updated", refresh);
    return () => window.removeEventListener("cardora:publications-updated", refresh);
  }, [invitationId]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/invitations/${invitationId}/publications`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const parsed = z.object({ invitationId: z.literal(invitationId), publications: z.array(dashboardPublicationSchema) }).parse(await response.json());
        if (parsed.publications.some((item) => item.invitation_id !== invitationId)) throw new Error();
        if (!controller.signal.aborted) { setPublications(parsed.publications); setError(""); }
      } catch {
        if (!controller.signal.aborted) setError("Không tải được các thiệp đã xuất bản.");
      }
    })();
    return () => controller.abort();
  }, [invitationId, attempt]);

  const date = (value: string | null) => value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat(localeLanguage(locale), { dateStyle: "medium" }).format(new Date(value))
    : t("Không có dữ liệu");
  if (error) return <p role="alert">{t(error)} <button type="button" className="text-link" onClick={() => setAttempt((value) => value + 1)}>{t("Tải lại")}</button></p>;
  if (!publications) return <p role="status">{t("Đang tải các thiệp đã xuất bản…")}</p>;
  if (!publications.length) return null;

  return <section className="publication-list" aria-label={t("Các thiệp đã xuất bản")}>
    <h3>{t("Các thiệp đã xuất bản")}</h3>
    {publications.map((publication) => {
      const cover = coverSource(publication);
      const guestAllowed = publicationAllowsGuestManagement(publication);
      const expiry = publication.entitlement?.expiresAt ?? publication.expires_at;
      const expired = !!expiry && Date.parse(expiry) <= now;
      const canView = publication.status === "published" && !expired
        && (!publication.entitlement || publication.entitlement.status === "active");
      const guestUrl = `/thiep-cua-toi/${invitationId}/khach-moi?${new URLSearchParams({ publicationId: publication.id })}`;
      return <article className="publication-list-item" key={publication.id}>
        {cover && <Image src={cover} alt="" width={100} height={72} unoptimized />}
        <div>
          <strong>{[publication.bride_name, publication.groom_name].filter(Boolean).join(" & ") || publication.slug}</strong>
          <p>/w/{publication.slug}</p>
          <p>{t("Gói")}: {publication.entitlement?.plan ?? t("Không có dữ liệu")} · {t(publication.entitlement ? "Đã thanh toán" : "Không có dữ liệu")}</p>
          <p>{t(publication.status === "unpublished" ? "Chưa xuất bản" : expired ? "Hết hạn" : publication.entitlement && publication.entitlement.status !== "active" ? "Không khả dụng" : "Đã xuất bản")}</p>
          <p>{t("Ngày xuất bản")}: {date(publication.published_at)} · {t("Hết hạn")}: {date(expiry)}</p>
          {guestAllowed && <PublicationStats invitationId={invitationId} publicationId={publication.id} />}
          <div className="invitation-card-actions">
            {canView && <Link href={`/w/${publication.slug}`} target="_blank">{t("Xem thiệp")}</Link>}
            <button type="button" onClick={() => {
              void navigator.clipboard.writeText(`${publicSiteOrigin(window.location.origin)}/w/${publication.slug}`)
                .then(() => setNotice("Đã sao chép liên kết thiệp."), () => setNotice("Không sao chép được liên kết. Hãy thử lại."));
            }}>{t("Sao chép liên kết")}</button>
            {guestAllowed && <Link href={guestUrl}>{t("Quản lý khách mời")}</Link>}
            {guestAllowed && <a href={`/api/invitations/${invitationId}/rsvps/export?${new URLSearchParams({ publicationId: publication.id })}`}>{t("Xuất Excel")}</a>}
          </div>
        </div>
      </article>;
    })}
    {notice && <p role="status">{t(notice)}</p>}
  </section>;
}
