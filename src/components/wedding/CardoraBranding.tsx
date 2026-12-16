import Link from "next/link";
import { InvitationText } from "./InvitationText";

export function CardoraBranding({ legacy = false }: { legacy?: boolean }) {
  return <Link href="/" aria-label="Cardora — trang chủ">{legacy
    ? <InvitationText textId="footer.credit">Được gửi gắm qua <strong>Cardora</strong> ♡</InvitationText>
    : <>Được gửi gắm qua <strong>Cardora</strong> ♡</>}</Link>;
}
