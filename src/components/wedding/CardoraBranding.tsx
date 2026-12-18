import Link from "next/link";
import { InvitationText } from "./InvitationText";
import { T, useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function CardoraBranding({ legacy = false }: { legacy?: boolean }) {
  const { t } = useInvitationLocale();
  return <Link href="/" aria-label={t("Cardora — trang chủ")}>{legacy
    ? <InvitationText textId="footer.credit"><T text="Được gửi gắm qua" /> <strong>Cardora</strong> ♡</InvitationText>
    : <><T text="Được gửi gắm qua" /> <strong>Cardora</strong> ♡</>}</Link>;
}
