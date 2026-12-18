"use client";

import { useSearchParams } from "next/navigation";
import { Heart } from "lucide-react";
import { z } from "zod";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function PersonalizedGreeting() {
  const params = useSearchParams();
  const { t } = useInvitationLocale();
  const name = params.get("guest");
  if (name === null) return null;
  const result = z.string().trim().min(1).max(60).safeParse(name);
  if (!result.success) return <p className="personalized-greeting-error" role="alert">{t("Tên khách mời trong link không hợp lệ. Mở lại link không có phần “guest” để xem thiệp mẫu.")}</p>;
  return <section className="personalized-greeting"><Heart size={20} strokeWidth={1} /><span>{t("Trân trọng kính mời")}</span><strong>{result.data}</strong><p>{t("Đến chung vui trong ngày chúng mình chung đôi.")}</p><small>{t("Lời mời demo · Không phải xác nhận đã gửi")}</small></section>;
}
