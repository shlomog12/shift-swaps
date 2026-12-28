import { SLOT_HOURS, formatShortDate, slotTime } from './dates';
import type { Shift, ShiftKey } from './types';

/** One shift changed in a roster edit that was not saved yet. */
export interface RosterChange extends ShiftKey {
  /** Who was on the shift when it was changed; the server refuses the edit if that is no longer so. */
  from: string | null;
  to: string;
  /** The shift has an open swap request, which the edit closes. */
  closesRequest: boolean;
  /** Set when someone else changed the shift meanwhile: who was on it before that. */
  staleFrom?: string | null;
}

const isSame = (a: ShiftKey, b: ShiftKey) => a.night === b.night && a.slot === b.slot;

const byDate = (a: ShiftKey, b: ShiftKey) => a.night.localeCompare(b.night) || a.slot - b.slot;

/** Puts `name` on the shift in the draft; choosing whoever is really on it takes the shift off the draft. */
export function setChange(draft: RosterChange[], shift: Shift, name: string): RosterChange[] {
  const rest = draft.filter((c) => !isSame(c, shift));
  if (name === shift.assignee) return rest;
  const change = {
    night: shift.night,
    slot: shift.slot,
    from: shift.assignee,
    to: name,
    closesRequest: shift.swap_requested,
  };
  return [...rest, change].sort(byDate);
}

/** The roster as it will be: changed shifts show the new name, and who was there in `before`. */
export function withDraft(shifts: Shift[], draft: RosterChange[]): Shift[] {
  if (draft.length === 0) return shifts;
  return shifts.map((s) => {
    const change = draft.find((c) => isSame(c, s));
    return change ? { ...s, assignee: change.to, before: s.assignee, swap_requested: false } : s;
  });
}

/** Brings a refused draft up to date with who is on the shifts now, marking what others changed. */
export function rebase(draft: RosterChange[], current: Shift[]): RosterChange[] {
  return draft.flatMap((c) => {
    const now = current.find((s) => isSame(s, c));
    if (!now || now.assignee === c.to) return [];
    const updated = { ...c, closesRequest: now.swap_requested };
    return now.assignee === c.from ? [updated] : [{ ...updated, from: now.assignee, staleFrom: c.from }];
  });
}

/** Everyone whose shifts change, except the editor: the people to tell. */
export function peopleToTell(draft: RosterChange[], isMine: (name: string | null) => boolean): string[] {
  const names = draft.flatMap((c) => [c.from, c.to]).filter((n): n is string => Boolean(n) && !isMine(n));
  return [...new Set(names)];
}

/** WhatsApp message to one person with everything that changed for them. */
export function editText(draft: RosterChange[], person: string, link: string): string {
  const lines = draft
    .filter((c) => c.from === person || c.to === person)
    .map((c) => {
      const when = `${slotTime(c.night, c.slot)} (${formatShortDate(c.night)})`;
      if (c.to !== person) return `• ${when} עבר ל${c.to}`;
      return `• ${when} עכשיו שלך${c.from ? `, במקום ${c.from}` : ''}`;
    });
  return `היי ${person}, עדכנתי את סידור המשמרות לפי מה שסגרנו:\n${lines.join('\n')}\n${link}`;
}

/** After an edit was taken back, to someone who may already have got the message above. */
export function editUndoneText(draft: RosterChange[], person: string, link: string): string {
  const dates = draft
    .filter((c) => c.from === person || c.to === person)
    .map((c) => `${formatShortDate(c.night)} ${SLOT_HOURS[c.slot]}`);
  return `היי ${person}, ביטלתי את השינוי בסידור. המשמרות חזרו למה שהיה קודם (${dates.join(', ')}).\n${link}`;
}

/** Notices of public._edit_roster: about everything that changed for the person, often several shifts. */
export function isRosterEditNotice(title: string): boolean {
  return title === 'המשמרות שלך השתנו' || title === 'שינוי בסידור בוטל';
}

/** Keeps the server's dates and hours ("11.1.2027 00:00-03:00") left-to-right inside Hebrew text. */
export function ltrHours(text: string): string {
  return text.replace(/\d{1,2}\.\d{1,2}\.\d{4} \d\d:\d\d-\d\d:\d\d/g, (when) => `\u2066${when}\u2069`);
}
