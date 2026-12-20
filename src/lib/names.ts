import { similarNames } from './similar';
import type { RosterName, Shift } from './types';

const same = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b && a.toLowerCase() === b.toLowerCase());
const plannedOf = (s: Shift) => ('planned_assignee' in s ? (s.planned_assignee ?? null) : s.assignee);

export interface NameStat {
  name: string;
  /** Someone signed in with this name. */
  claimed: boolean;
  /** Shifts with the name, now or in the original roster: what a rename moves. */
  shifts: number;
  /** Of them, from `today` on. */
  upcoming: number;
  /** The latest night with the name (null without shifts). */
  lastNight: string | null;
}

/** A name with no shift ahead and no account: most likely someone who left (kept only by past shifts). */
export function inactiveName(stat: NameStat): boolean {
  return !stat.claimed && stat.upcoming === 0;
}

/** Every roster name with its shifts, alphabetically. */
export function nameStats(roster: RosterName[], shifts: Shift[], today: string): NameStat[] {
  const stats = new Map<string, NameStat>();
  for (const r of roster) stats.set(r.name.toLowerCase(), { name: r.name, claimed: r.claimed, shifts: 0, upcoming: 0, lastNight: null });
  for (const s of shifts) {
    const names = new Set([s.assignee, plannedOf(s)].filter((n): n is string => !!n).map((n) => n.toLowerCase()));
    for (const key of names) {
      const stat = stats.get(key);
      if (!stat) continue;
      stat.shifts++;
      if (s.night >= today) stat.upcoming++;
      if (!stat.lastNight || s.night > stat.lastNight) stat.lastNight = s.night;
    }
  }
  return [...stats.values()].sort((a, b) => a.name.localeCompare(b.name, 'he'));
}

/**
 * Pairs of names that may be the same person ("משה" and "משה כהן", "דניאל" and "דנייאל"), each pair once.
 * The first of a pair is the one to merge away: one with no account before one with an account, then the one
 * with fewer shifts.
 */
export function likelyDuplicates(stats: NameStat[]): [NameStat, NameStat][] {
  const byName = new Map(stats.map((s) => [s.name, s]));
  const names = stats.map((s) => s.name);
  const seen = new Set<string>();
  const out: [NameStat, NameStat][] = [];
  for (const a of stats) {
    for (const name of similarNames(a.name, names, 3)) {
      const b = byName.get(name)!;
      // Two accounts cannot be merged here.
      if (a.claimed && b.claimed) continue;
      const key = [a.name, b.name].sort().join('\n');
      if (seen.has(key)) continue;
      seen.add(key);
      const aFirst = a.claimed !== b.claimed ? !a.claimed : a.shifts !== b.shifts ? a.shifts < b.shifts : a.name.length < b.name.length;
      out.push(aFirst ? [a, b] : [b, a]);
    }
  }
  return out;
}

/** Nights where merging `from` into `to` puts the same person on both shifts (now or in the original). */
export function mergeClashes(shifts: Shift[], from: string, to: string): string[] {
  const nights = new Map<string, Shift[]>();
  for (const s of shifts) nights.set(s.night, [...(nights.get(s.night) ?? []), s]);
  const out: string[] = [];
  for (const [night, pair] of nights) {
    if (pair.length < 2) continue;
    // Both shifts are `to` after the merge, in the current roster or in the original one.
    const bothTo = (pick: (s: Shift) => string | null) => pair.every((s) => same(pick(s), from) || same(pick(s), to));
    const clash = (pick: (s: Shift) => string | null) => bothTo(pick) && pair.some((s) => same(pick(s), from));
    if (clash((s) => s.assignee) || clash(plannedOf)) out.push(night);
  }
  return out.sort();
}
