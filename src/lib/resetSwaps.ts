import { hasStarted } from './dates';
import type { ImportRow } from './importSheet';
import type { Shift, Slot } from './types';

export interface ResetChange {
  night: string;
  slot: Slot;
  /** Who does it now. */
  actual: string | null;
  /** Who the original roster says. */
  planned: string | null;
}

const same = (a: string | null, b: string | null) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

/**
 * Putting the actual roster back to the original one, for shifts that have not started: which shifts change,
 * and the import rows that do it (a night per row; a shift that already started keeps who did it).
 * Shifts without an original (before the planned-roster migration) are left alone.
 */
export function resetToPlan(shifts: Shift[], now: Date = new Date()): { changes: ResetChange[]; rows: ImportRow[] } {
  const byNight = new Map<string, { 1?: Shift; 2?: Shift }>();
  for (const s of shifts) byNight.set(s.night, { ...byNight.get(s.night), [s.slot]: s });

  const changes: ResetChange[] = [];
  const rows: ImportRow[] = [];
  for (const night of [...byNight.keys()].sort()) {
    const slots = byNight.get(night)!;
    const target = (slot: Slot): string | null => {
      const s = slots[slot];
      if (!s) return null;
      if (!('planned_assignee' in s) || hasStarted(night, slot, now)) return s.assignee;
      return s.planned_assignee ?? null;
    };
    let changed = false;
    for (const slot of [1, 2] as const) {
      const s = slots[slot];
      if (s && !same(target(slot), s.assignee)) {
        changes.push({ night, slot, actual: s.assignee, planned: target(slot) });
        changed = true;
      }
    }
    if (changed) rows.push({ night, slot1: target(1), slot2: target(2) });
  }
  return { changes, rows };
}
