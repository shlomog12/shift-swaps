import { addDays, dayName, formatDate, israelNow, nightLabel } from './dates';
import type { Slot } from './types';

const PARAM = 'remind';

/** Used until an admin writes their own message. */
export const DEFAULT_TEMPLATE = 'היי {שם}, תזכורת: יש לך שמירה {לילה} בשעות {שעות}. שמירה טובה!';

/** The placeholders a message can hold, with what each becomes (shown as hints next to the editor). */
export const PLACEHOLDERS: { key: string; meaning: string }[] = [
  { key: '{שם}', meaning: 'שם השומר' },
  { key: '{לילה}', meaning: 'הלילה שבין רביעי לחמישי' },
  { key: '{שעות}', meaning: '00:00–03:00' },
  { key: '{יום}', meaning: 'היום שבו המשמרת (חמישי)' },
  { key: '{תאריך}', meaning: 'התאריך (4.12.2026)' },
];

// Left-to-right marks around the dash keep the range in order inside Hebrew (they are invisible in WhatsApp).
const PLAIN_HOURS: Record<Slot, string> = { 1: '00:00\u200e–\u200e03:00', 2: '03:00\u200e–\u200e06:00' };
// Dates and night labels may carry Unicode isolates for the app's own text; a chat message gets plain text.
const plain = (text: string) => text.replace(/[\u2060\u2066-\u2069]/g, '');

/** The message for one guard, with the placeholders filled in. */
export function fillTemplate(template: string, guard: { name: string; night: string; slot: Slot }): string {
  const values: Record<string, string> = {
    '{שם}': guard.name,
    '{לילה}': plain(nightLabel(guard.night)),
    '{שעות}': PLAIN_HOURS[guard.slot],
    '{יום}': dayName(guard.night),
    '{תאריך}': plain(formatDate(guard.night)),
  };
  return (template.trim() || DEFAULT_TEMPLATE).replace(/\{[^{}]+\}/g, (key) => values[key] ?? key);
}

/**
 * The night a reminder is about (mirrors public._reminder_night): in the evening and during the day the coming
 * night, dated the next day; after midnight and until 06:00, the night already under way.
 */
export function reminderNight(now: Date = new Date()): string {
  const { date, time } = israelNow(now);
  return time < '06:00' ? date : addDays(date, 1);
}

/** The night a reminder notice asked for (…/?remind=2026-12-04), taken off the address. */
export function takeReminderFromUrl(): string | null {
  const url = new URL(window.location.href);
  const value = url.searchParams.get(PARAM);
  if (value === null) return null;
  url.searchParams.delete(PARAM);
  window.history.replaceState(null, '', url.toString());
  return reminderOfUrl(`?${PARAM}=${value}`);
}

/** The night in a notice's link, if it is a reminder notice. */
export function reminderOfUrl(link: string | null | undefined): string | null {
  return link?.match(/[?&]remind=(\d{4}-\d{2}-\d{2})\b/)?.[1] ?? null;
}
