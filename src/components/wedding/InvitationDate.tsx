"use client";

import { useInvitationLocale } from "@/components/i18n/LocaleProvider";
import { formatWeddingDate, type WeddingData } from "@/lib/wedding";

export function InvitationDate({ date, options }: { date: string | WeddingData; options?: Intl.DateTimeFormatOptions }) {
  const { locale } = useInvitationLocale();
  return formatWeddingDate(date, options, locale);
}
