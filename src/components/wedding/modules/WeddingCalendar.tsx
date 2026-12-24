"use client";

import { InvitationText } from "../InvitationText";

import { useRef } from "react";
import { useInView } from "motion/react";
import { Church, Glasses, Heart, House, MapPin } from "lucide-react";
import { dateParts, lunarDateLabel, lunarWeddingDateLabel, monthCells } from "@/lib/wedding-calendar";
import type { ResolvedWeddingDocument } from "@/lib/wedding-document";
import { Countdown } from "../interactions";
import "@/app/wedding-modules.css";
import { useWeddingAnimation } from "../animation/AnimationProvider";
import { useInvitationLocale } from "@/components/i18n/LocaleProvider";

export function WeddingCalendar({ document }: { document: ResolvedWeddingDocument; weddingId: string }) {
  const root = useRef<HTMLElement>(null);
  const inView = useInView(root);
  const animation = useWeddingAnimation();
  const { locale, t } = useInvitationLocale();
  const language = locale === "en" ? "en-US" : "vi-VN";
  const { calendarSettings: settings } = document;
  const dates = [document.weddingDate, ...document.weddingEvents.filter((event) => event.visible).map((event) => event.date)];
  const months = [...new Set(dates.map((date) => { const p = dateParts(date, settings.timezone); return `${p.year}-${p.month}`; }))];
  return <section ref={root} className={`wedding-calendar calendar-${settings.style}${inView && animation.active && !animation.paused ? " calendar-motion-enabled" : ""}`} id="wedding-calendar" aria-label={t("Lịch ngày cưới")}>
    <div className="wedding-section-heading"><span className="calendar-ornament" aria-hidden="true">♡</span><InvitationText as="h2" textId="calendar.heading">Ngày mình thành đôi</InvitationText><InvitationText as="p" textId="calendar.subtitle">Giữ một ngày thật đẹp để cùng nhau chung vui.</InvitationText></div>
    <div className="wedding-months">{months.map((key) => {
      const [year, month] = key.split("-").map(Number);
      const monthName = locale === "en" ? new Intl.DateTimeFormat(language, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1))) : `Tháng ${month}`;
      if (year < 1900 || year > 2199) return <div key={key} className="wedding-month"><InvitationText as="h3" textId={`calendar:month:${key}:title`} binding="date" generated>{monthName} <span>{year}</span></InvitationText><p role="status">{t("Lịch hiển thị hỗ trợ năm 1900–2199. Ngày đã lưu vẫn được giữ; hãy chỉnh ngày trong trình biên tập.")}</p></div>;
      const highlighted = dates.map((date) => dateParts(date, settings.timezone)).filter((p) => p.year === year && p.month === month).map((p) => p.day);
      return <div key={key} className="wedding-month"><InvitationText as="h3" textId={`calendar:month:${key}:title`} binding="date" generated>{monthName} <span>{year}</span></InvitationText><div className="wedding-calendar-grid" role="table" aria-label={locale === "en" ? `${monthName} ${year}` : `Tháng ${month} năm ${year}`}>
        <div role="row" className="calendar-week">{(locale === "en" ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]).map((day) => <span role="columnheader" key={day}>{day}</span>)}</div>
        {Array.from({ length: monthCells(year, month).length / 7 }, (_, week) => <div role="row" className="calendar-week" key={week}>{monthCells(year, month).slice(week * 7, week * 7 + 7).map((day, index) => <span role="cell" key={index} aria-label={day ? `${day}/${month}/${year}${highlighted.includes(day) ? locale === "en" ? ", wedding day" : ", ngày cưới" : ""}` : undefined} className={day && highlighted.includes(day) ? "calendar-day-special" : ""}>{day}{day && highlighted.includes(day) && <Heart aria-hidden="true" />}</span>)}</div>)}
      </div>{settings.lunar && <InvitationText as="p" textId={`calendar:month:${key}:lunar`} binding="date" generated className="lunar-date">{[...new Set(highlighted)].map((day) => lunarDateLabel(year, month, day, locale)).join(" · ")}</InvitationText>}</div>;
    })}</div>
    {settings.countdown && <Countdown date={document.weddingDate} />}
    {document.weddingEvents.some((event) => event.visible) && <div className="calendar-schedule">
      <InvitationText as="h2" textId="calendar.schedule.heading" className="calendar-schedule-heading">Lịch trình ngày cưới</InvitationText>
      <ol className="calendar-event-timeline">{document.weddingEvents.filter((event) => event.visible).map((event) => <li key={event.id}>
        {animation.slug === "the-vow" && <span className="vow-event-icon" aria-hidden="true">{event.kind === "bride" ? <House size={18} /> : event.kind === "groom" ? <Church size={18} /> : event.kind === "reception" ? <Glasses size={18} /> : <Heart size={18} />}</span>}
        <InvitationText as="time" textId={`calendar:event:${event.id}:date`} binding={`event:${event.id}:date`} generated dateTime={event.date}>
          <span className="calendar-event-time">{new Intl.DateTimeFormat(language, { timeZone: event.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(event.date))}</span>
          <span className="calendar-event-date">{new Intl.DateTimeFormat(language, { timeZone: event.timezone, day: "2-digit", month: "2-digit" }).format(new Date(event.date))}</span>
        </InvitationText>
        <div><InvitationText as="h3" textId={`calendar:event:${event.id}:title`} binding={`event:${event.id}:title`}>{event.title}</InvitationText><InvitationText as="p" textId={`calendar:event:${event.id}:venue`} binding={`event:${event.id}:venue`}>{event.venue}</InvitationText>{animation.slug === "the-vow" && event.address && <p className="vow-event-address"><MapPin size={13} aria-hidden="true" />{event.address}</p>}{settings.lunar && <span className="event-lunar-date">{lunarWeddingDateLabel(event.date, event.timezone, true, locale)}</span>}</div>
      </li>)}</ol>
    </div>}
  </section>;
}
