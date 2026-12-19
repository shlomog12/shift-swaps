import { addDays, daysBetween } from './dates';
import type { ImportRow } from './importSheet';
import type { Shift } from './types';

/**
 * What changes in the people between the source roster and the next one. Nothing is assigned automatically:
 * a leaver's shifts become open for the admin to fill, and a newcomer's shifts are set by the admin in the
 * preview.
 */
export type PeopleChange =
  | { kind: 'replace'; from: string; to: string } // X's shifts go to Y
  | { kind: 'remove'; name: string }; // X left: their shifts become open

/**
 * How the next roster is built. `rotation`: everyone takes turns, carrying on from where the turns stopped, so
 * whoever served most recently waits longest. `copy`: the source nights are copied as they are, moved forward.
 */
export type ContinuationMode = 'rotation' | 'copy';

export interface ContinuationOptions {
  /** The source: the original roster in this range. */
  from: string;
  to: string;
  /** First night of the new roster. */
  start: string;
  /** Who was on the first shift of a night is on the second, and back. */
  swapSlots: boolean;
  changes: PeopleChange[];
}

export interface RotationOptions {
  /** The source the order of turns is learned from: the original roster in this range. */
  from: string;
  to: string;
  /** First and last night of the new roster. */
  start: string;
  end: string;
  /**
   * Hours change every round: each person is put on the other shift of the night than on their previous one
   * (00:00 after 03:00 and back), where the person sharing the night allows it.
   */
  alternateSlots: boolean;
  changes: PeopleChange[];
  /** New people: they join at the end of the line. */
  joiners: string[];
}

/** Nights the rotation looks back to learn the line of turns, so a long cycle (many people) is seen whole. */
export const ROTATION_LOOKBACK = 90;

/** Shifts in a night. */
const SHIFTS_PER_NIGHT = 2;

/**
 * Nights for `cycles` full rounds of `people` (everyone on `cycles` times). With an odd number of people a
 * round ends halfway through a night: the last night is filled too, by the first ones of the next round.
 */
export function nightsForCycles(people: number, cycles: number): number {
  if (people <= 0 || cycles <= 0) return 0;
  return Math.ceil((people * cycles) / SHIFTS_PER_NIGHT);
}

const same = (a: string | null, b: string | null) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
const plannedName = (s: Shift) => ('planned_assignee' in s ? (s.planned_assignee ?? null) : s.assignee);

/**
 * The line of turns at the end of [from, to] in the original roster: everyone who served in it, the one whose
 * last shift is longest ago first. In a regular rotation this is exactly who comes next, and after that.
 */
export function rotationQueue(shifts: Shift[], from: string, to: string): string[] {
  return [...lastShifts(shifts, from, to).values()].sort((a, b) => a.at.localeCompare(b.at)).map((p) => p.name);
}

/** Everyone's last shift in [from, to] of the original roster, by lower-case name. */
function lastShifts(shifts: Shift[], from: string, to: string): Map<string, { name: string; at: string; slot: 1 | 2 }> {
  const last = new Map<string, { name: string; at: string; slot: 1 | 2 }>();
  for (const s of shifts) {
    const name = plannedName(s)?.trim();
    if (!name || s.night < from || s.night > to) continue;
    const at = `${s.night}/${s.slot}`;
    const key = name.toLowerCase();
    const seen = last.get(key);
    if (!seen || at > seen.at) last.set(key, { name, at, slot: s.slot });
  }
  return last;
}

/**
 * The next roster as a true rotation: the line of turns from the source (see rotationQueue) with the changes
 * in people applied (a replacement takes the leaver's place in line, a leaver is out, a joiner joins at the
 * end), then every shift from `start` to `end` goes to the one at the front of the line, who moves to the
 * back. So everyone gets the same number of shifts, give or take one, and over the rosters it evens out.
 */
export function generateRotation(shifts: Shift[], opts: RotationOptions): ImportRow[] {
  const queue = rotationLine(rotationQueue(shifts, opts.from, opts.to), opts.changes, opts.joiners);
  if (queue.length === 0 || opts.end < opts.start) return [];

  // Everyone's previous shift of the night (1 or 2); a replacement carries on from the one they replace.
  const lastSlot = new Map([...lastShifts(shifts, opts.from, opts.to)].map(([key, p]) => [key, p.slot]));
  for (const change of opts.changes) {
    const from = lastSlot.get((change.kind === 'replace' ? change.from : '').toLowerCase());
    const to = change.kind === 'replace' ? change.to.trim().toLowerCase() : '';
    if (from && to && !lastSlot.has(to)) lastSlot.set(to, from);
  }
  /** Whether `name` on `slot` is on the other shift than last time (or has no last time). */
  const flips = (name: string | null, slot: 1 | 2) => !name || lastSlot.get(name.toLowerCase()) !== slot;

  let at = 0;
  const next = () => queue[at++ % queue.length];
  const rows: ImportRow[] = [];
  for (let night = opts.start; night <= opts.end; night = addDays(night, 1)) {
    let first: string | null = next();
    // One person alone cannot take both shifts of a night.
    let second: string | null = queue.length > 1 ? next() : null;
    if (opts.alternateSlots) {
      // Turned around when that gives more of the two the other hours than last time; on a tie (both had the
      // same shift last time), the first in line gets the change.
      const kept = Number(flips(first, 1)) + Number(flips(second, 2));
      const turned = Number(flips(second, 1)) + Number(flips(first, 2));
      if (turned > kept || (turned === kept && !flips(first, 1) && flips(first, 2))) [first, second] = [second, first];
      if (first) lastSlot.set(first.toLowerCase(), 1);
      if (second) lastSlot.set(second.toLowerCase(), 2);
    }
    rows.push({ night, slot1: first, slot2: second });
  }
  return rows;
}

/**
 * The line of turns with the changes in people: a replacement takes the leaver's place in line, a leaver is
 * out, a joiner joins at the end. Changes not filled in yet (an empty name) are skipped.
 */
export function rotationLine(line: string[], changes: PeopleChange[], joiners: string[]): string[] {
  let queue = [...line];
  for (const change of changes) {
    if (change.kind === 'replace') {
      const to = change.to.trim();
      if (!to) continue;
      // Someone already in line taking over: they keep their own turn, the leaver's is gone.
      queue = queue.some((n) => same(n, to))
        ? queue.filter((n) => !same(n, change.from))
        : queue.map((n) => (same(n, change.from) ? to : n));
    } else {
      queue = queue.filter((n) => !same(n, change.name));
    }
  }
  for (const joiner of joiners.map((j) => j.trim())) {
    if (joiner && !queue.some((n) => same(n, joiner))) queue.push(joiner);
  }
  return queue;
}

/**
 * The next roster, built from the original roster of [from, to]: every night moved by the same number of
 * days so it starts at `start`, optionally with the first and second shifts swapped, and then the changes
 * in people applied in order. The result is in the import format, ready to preview and import.
 */
export function generateContinuation(shifts: Shift[], opts: ContinuationOptions): ImportRow[] {
  const offset = daysBetween(opts.from, opts.start);
  const planned = plannedName;
  const nights = new Map<string, ImportRow>();
  for (const s of shifts) {
    if (s.night < opts.from || s.night > opts.to) continue;
    const night = addDays(s.night, offset);
    const row = nights.get(night) ?? { night, slot1: null, slot2: null };
    const slot = opts.swapSlots ? (s.slot === 1 ? 2 : 1) : s.slot;
    if (slot === 1) row.slot1 = planned(s);
    else row.slot2 = planned(s);
    nights.set(night, row);
  }
  const rows = [...nights.values()].sort((a, b) => a.night.localeCompare(b.night));

  for (const change of opts.changes) {
    if (change.kind === 'replace') replace(rows, change.from, change.to);
    else remove(rows, change.name);
  }
  return rows;
}

function replace(rows: ImportRow[], from: string, to: string) {
  for (const row of rows) {
    if (same(row.slot1, from)) row.slot1 = to;
    if (same(row.slot2, from)) row.slot2 = to;
  }
}

function remove(rows: ImportRow[], name: string) {
  for (const row of rows) {
    if (same(row.slot1, name)) row.slot1 = null;
    if (same(row.slot2, name)) row.slot2 = null;
  }
}

/** Months the next roster covers by default. */
export const DEFAULT_MONTHS = 3;

/** The day `months` months after `iso` (the 31st of a short month falls back to its last day). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/**
 * Default dates for the next roster: it starts on the first night from `today` with nobody on it (no shifts,
 * or both shifts empty; one open shift in a built night does not count) and runs DEFAULT_MONTHS months. The
 * source is the same number of days right before it, so the order simply carries on, whatever the weekday.
 * Null when there is no roster yet.
 */
export function defaultContinuationRange(
  shifts: Shift[],
  today: string,
): { from: string; to: string; start: string; end: string } | null {
  if (shifts.length === 0) return null;
  const planned = (s: Shift) => ('planned_assignee' in s ? (s.planned_assignee ?? null) : s.assignee);
  const filled = new Set(shifts.filter((s) => planned(s) || s.assignee).map((s) => s.night));
  let start = today;
  while (filled.has(start)) start = addDays(start, 1);
  const end = addDays(addMonths(start, DEFAULT_MONTHS), -1);
  const length = daysBetween(start, end) + 1;
  return { from: addDays(start, -length), to: addDays(start, -1), start, end };
}
