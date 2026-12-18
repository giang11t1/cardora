"use client";

import { InvitationLocaleProvider, T } from "./LocaleProvider";

export function InvitationUnavailable({ expired = false }: { expired?: boolean }) {
  return <InvitationLocaleProvider><main id="main-content" className="route-state">
    <h1><T text={expired ? "Thiệp mời đã hết thời hạn hiển thị" : "Lời mời này chưa có ở đây."} /></h1>
    <p><T text={expired ? "Cảm ơn bạn đã ghé thăm. Vui lòng liên hệ chủ thiệp để biết thêm thông tin." : "Vui lòng kiểm tra lại đường dẫn hoặc liên hệ chủ thiệp."} /></p>
  </main></InvitationLocaleProvider>;
}

export function InvitationLoading() {
  return <InvitationLocaleProvider><main className="route-state" role="status"><T text="Đang mở thiệp…" /></main></InvitationLocaleProvider>;
}
