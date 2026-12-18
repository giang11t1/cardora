import { getLunarDate, getYearCanChi } from "@dqcai/vn-lunar";
import { DEFAULT_TIMEZONE, timezoneSchema, type WeddingEvent } from "./wedding-modules.ts";

export function dateParts(instant: string, timeZone = DEFAULT_TIMEZONE) {
  timezoneSchema.parse(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant));
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day"), hour: value("hour"), minute: value("minute"), second: value("second") };
}
export function localDateTime(instant: string, timeZone = DEFAULT_TIMEZONE) {
  const p = dateParts(instant, timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
/** Resolve IANA wall-clock time, rejecting DST gaps and ambiguous repeated times. */
export function zonedDateTimeToIso(local: string, timeZone = DEFAULT_TIMEZONE): string {
  timezoneSchema.parse(timeZone);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) throw new Error("Nhập đủ ngày và giờ.");
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  if (year < 1900 || year > 2199 || new Date(naive).toISOString().slice(0, 16) !== local) throw new Error("Ngày giờ không hợp lệ; chọn năm 1900–2199.");
  const candidates = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 6) {
    const sample = naive + hours * 3600000;
    const p = dateParts(new Date(sample).toISOString(), timeZone);
    const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - sample;
    const candidate = naive - offset;
    if (localDateTime(new Date(candidate).toISOString(), timeZone) === local) candidates.add(candidate);
  }
  if (!candidates.size) throw new Error("Giờ này không tồn tại do đổi giờ mùa hè. Chọn giờ khác.");
  if (candidates.size > 1) throw new Error("Giờ này xuất hiện hai lần do đổi giờ mùa hè. Chọn giờ không trùng.");
  return new Date([...candidates][0]).toISOString();
}
export function monthCells(year: number, month: number): (number | null)[] {
  if (!Number.isInteger(year) || year < 1900 || year > 2199 || !Number.isInteger(month) || month < 1 || month > 12) throw new Error("Tháng hoặc năm không hợp lệ.");
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array<null>(offset).fill(null), ...Array.from({ length: days }, (_, index) => index + 1)];
  while (cells.length % 7) cells.push(null);
  return cells;
}
export function lunarDateLabel(year: number, month: number, day: number, locale: "vi" | "en" = "vi"): string {
  if (year < 1900 || year > 2199) return locale === "en" ? "Lunar dates support years 1900–2199." : "Âm lịch hỗ trợ năm 1900–2199.";
  const date = getLunarDate(day, month, year);
  if (!date.isValid()) return locale === "en" ? "Could not calculate the lunar date." : "Không tính được ngày âm lịch.";
  if (locale === "en") return `${date.month}/${date.day}/${date.year}${date.leap ? " (leap month)" : ""} lunar`;
  return `${date.day}/${date.month}${date.leap ? " nhuận" : ""}/${date.year} âm lịch`;
}
export function lunarWeddingDateLabel(instant: string, timeZone = DEFAULT_TIMEZONE, compact = false, locale: "vi" | "en" = "vi"): string {
  const { year, month, day } = dateParts(instant, timeZone);
  if (year < 1900 || year > 2199) return locale === "en" ? "Lunar dates support years 1900–2199." : "Âm lịch hỗ trợ năm 1900–2199.";
  const date = getLunarDate(day, month, year);
  if (!date.isValid()) return locale === "en" ? "Could not calculate the lunar date." : "Không tính được ngày âm lịch.";
  // The calendar library misspells the Bính heavenly stem as "Bình".
  const canChi = getYearCanChi(date.year).replace(/^Bình\b/u, "Bính");
  if (locale === "en") return `${compact ? `${date.month}/${date.day}` : `Month ${date.month}, day ${date.day}`}${date.leap ? " (leap month)" : ""}, year ${canChi} (lunar)`;
  const lunarDay = compact ? `${date.day}/${date.month}` : `Ngày ${date.day} tháng ${date.month}`;
  return `${lunarDay}${date.leap ? " nhuận" : ""} năm ${canChi} (Âm lịch)`;
}
const utcStamp = (date: string) => new Date(date).toISOString().replaceAll(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const escapeIcs = (value: string) => value.replaceAll("\\", "\\\\").replaceAll("\r\n", "\n").replaceAll("\r", "\n").replaceAll("\n", "\\n").replaceAll(";", "\\;").replaceAll(",", "\\,");
function foldLine(line: string): string {
  const lines: string[] = [];
  let part = "";
  const encoder = new TextEncoder();
  for (const character of line) {
    if (encoder.encode(part + character).length > 75) { lines.push(part); part = " "; }
    part += character;
  }
  lines.push(part);
  return lines.join("\r\n");
}
export function eventIcs(event: WeddingEvent, weddingId: string, now = new Date().toISOString()): string {
  const end = new Date(new Date(event.date).getTime() + event.durationMinutes * 60000).toISOString();
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hy Studio//Wedding Calendar//VI", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-TIMEZONE:${event.timezone}`, "BEGIN:VEVENT", `UID:${encodeURIComponent(weddingId)}-${encodeURIComponent(event.id)}@hy-studio.local`,
    `DTSTAMP:${utcStamp(now)}`, `DTSTART:${utcStamp(event.date)}`, `DTEND:${utcStamp(end)}`,
    `SUMMARY:${escapeIcs(event.title)}`, `LOCATION:${escapeIcs(`${event.venue}, ${event.address}`)}`,
    `DESCRIPTION:${escapeIcs(`${event.description}\nMúi giờ buổi lễ: ${event.timezone}`)}`, "END:VEVENT", "END:VCALENDAR", ""].map(foldLine).join("\r\n");
}
export function googleCalendarUrl(event: WeddingEvent): string {
  const end = new Date(new Date(event.date).getTime() + event.durationMinutes * 60000).toISOString();
  const url = new URL("https://calendar.google.com/calendar/render");
  Object.entries({ action: "TEMPLATE", text: event.title, dates: `${utcStamp(event.date)}/${utcStamp(end)}`, ctz: event.timezone, location: `${event.venue}, ${event.address}`, details: event.description }).forEach(([key, value]) => url.searchParams.set(key, value));
  return url.href;
}
