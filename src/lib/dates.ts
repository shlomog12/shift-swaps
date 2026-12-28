import type { Slot } from './types';

const TIME_ZONE = 'Asia/Jerusalem';
const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTH_NAMES = [
  'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
  'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר',
];

// Wrapped in Unicode isolates so the range reads left-to-right inside Hebrew text.
const ltr = (text: string) => `\u2066${text}\u2069`;

// Word joiners around the dash keep a range from breaking across lines.
export const SLOT_HOURS: Record<Slot, string> = { 1: ltr('00:00\u2060–\u206003:00'), 2: ltr('03:00\u2060–\u206006:00') };
export const SLOT_NAME: Record<Slot, string> = { 1: 'ראשונה', 2: 'שנייה' };

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

function toUtc(iso: string): Date {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return fromUtc(date);
}

export function addDays(iso: string, days: number): string {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

export function dayName(iso: string): string {
  return DAY_NAMES[toUtc(iso).getUTCDay()];
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(iso: string): number {
  return toUtc(iso).getUTCDay();
}

export function dayOfMonth(iso: string): number {
  return parts(iso)[2];
}

/** First and last day of the Sunday-to-Saturday weeks that cover the month. */
export function monthGridBounds(key: string): { from: string; to: string } {
  const { from, to } = monthBounds(key);
  return { from: addDays(from, -dayOfWeek(from)), to: addDays(to, 6 - dayOfWeek(to)) };
}

/**
 * "הלילה שבין רביעי לחמישי". A shift is dated by the day its hours fall on (it starts at
 * midnight), so the night always names both the evening before and that day.
 */
export function nightLabel(iso: string): string {
  return `הלילה שבין ${dayName(addDays(iso, -1))} ל${dayName(iso)}`;
}

/** Compact form of nightLabel for narrow rows: "רביעי ← חמישי". */
export function nightShortLabel(iso: string): string {
  return `${dayName(addDays(iso, -1))} ← ${dayName(iso)}`;
}

/** Shift hours with the day they fall on: "חמישי 00:00–03:00". */
export function slotTime(night: string, slot: Slot): string {
  return `${dayName(night)} ${SLOT_HOURS[slot]}`;
}

export function formatDate(iso: string): string {
  const [y, m, d] = parts(iso);
  return ltr(`${d}.${m}.${y}`);
}

export function formatShortDate(iso: string): string {
  const [, m, d] = parts(iso);
  return ltr(`${d}.${m}`);
}

/** "26.11–2.12" (or with years), as one left-to-right run so it does not flip inside Hebrew text. */
export function formatDateRange(from: string, to: string, withYear = false): string {
  const short = (iso: string) => {
    const [y, m, d] = parts(iso);
    return withYear ? `${d}.${m}.${y}` : `${d}.${m}`;
  };
  return ltr(`${short(from)}\u2060–\u2060${short(to)}`);
}

export function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : `${count} ${many}`;
}

export function shiftTitle(night: string, slot: Slot): string {
  return `${formatDate(night)} · ${SLOT_HOURS[slot]}`;
}

/** Current date and time in Israel as "YYYY-MM-DD" and "HH:MM". */
export function israelNow(now: Date = new Date()): { date: string; time: string } {
  const values: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)) {
    values[part.type] = part.value;
  }
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

export function israelToday(): string {
  return israelNow().date;
}

/** True once the shift has started (mirrors public.shift_start in the database). */
export function hasStarted(night: string, slot: Slot, now: Date = new Date()): boolean {
  const { date, time } = israelNow(now);
  const start = slot === 1 ? '00:00' : '03:00';
  return `${date}T${time}` >= `${night}T${start}`;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return fromUtc(date).slice(0, 7);
}

export function monthBounds(key: string): { from: string; to: string } {
  const from = `${key}-01`;
  const to = addDays(`${shiftMonth(key, 1)}-01`, -1);
  return { from, to };
}

export function monthName(key: string): string {
  return MONTH_NAMES[Number(key.slice(5)) - 1];
}

export function monthTitle(key: string): string {
  return `${monthName(key)} ${key.slice(0, 4)}`;
}

export function formatDateTime(timestamp: string): string {
  return new Intl.DateTimeFormat('he-IL', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'numeric',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

/** Whole days from `from` to `to` (both "YYYY-MM-DD"). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);
}

/** How soon an upcoming shift starts, in words: "הלילה", "מחר בלילה", "בעוד 5 ימים". */
export function startsInLabel(night: string, slot: Slot, now: Date = new Date()): string {
  const days = daysBetween(israelNow(now).date, night);
  if (days <= 0) return `עוד מעט, ב־${ltr(slot === 1 ? '00:00' : '03:00')}`;
  if (days === 1) return 'הלילה';
  if (days === 2) return 'מחר בלילה';
  return `בעוד ${days} ימים`;
}

/** "הלילה", "מחר בלילה" or "עוד מעט" for a shift starting within two days; null otherwise. */
export function urgencyLabel(night: string, slot: Slot, now: Date = new Date()): string | null {
  return daysBetween(israelNow(now).date, night) <= 2 ? startsInLabel(night, slot, now) : null;
}

/** The Sunday that starts the week of the given night. */
export function weekStart(iso: string): string {
  return addDays(iso, -dayOfWeek(iso));
}

/** Heading for a week of nights: "השבוע", "שבוע הבא", or its date range. */
export function weekLabel(start: string, today: string): string {
  const diff = daysBetween(weekStart(today), start) / 7;
  if (diff <= 0) return 'השבוע';
  if (diff === 1) return 'שבוע הבא';
  return `שבוע ${formatDateRange(start, addDays(start, 6))}`;
}

/** The reminder job runs at 18:00 UTC (see the push-notifications migration). */
const REMINDER_UTC_HOUR = 18;

/** The evening reminder's time in Israel today, e.g. "20:00" in winter and "21:00" in summer. */
export function reminderTime(now = new Date()): string {
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), REMINDER_UTC_HOUR));
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }).format(at);
}

/** An unambiguous date with the month's name, e.g. "יום שני, 4 בינואר 2027" (date fields, where 01/04 could be read either way). */
export function formatLongDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('he-IL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(y, m - 1, d));
}

/** "עכשיו", "לפני 5 דק׳", "לפני 3 שעות", "אתמול", or the short date: when a notice arrived. */
export function timeAgo(timestamp: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(timestamp).getTime()) / 60_000);
  if (minutes < 1) return 'עכשיו';
  if (minutes < 60) return `לפני ${minutes} דק׳`;
  const hours = Math.floor(minutes / 60);
  const today = israelNow(now).date;
  const day = israelNow(new Date(timestamp)).date;
  if (day === today) return hours === 1 ? 'לפני שעה' : `לפני ${hours} שעות`;
  if (day === addDays(today, -1)) return 'אתמול';
  return formatShortDate(day);
}
