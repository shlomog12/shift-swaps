import type { AuditEntry } from './types';

export interface SwapBalance {
  name: string;
  /** Shifts handed to someone else. */
  given: number;
  /** Shifts taken from someone else. */
  taken: number;
  /** Open shifts taken. */
  open: number;
}

/**
 * Per person, shifts handed over and taken in swaps, from the history. An exchange counts both ways for both
 * sides. Most active first.
 */
export function swapBalances(entries: AuditEntry[]): SwapBalance[] {
  const rows = new Map<string, SwapBalance>();
  const row = (name: unknown) => {
    if (typeof name !== 'string' || !name) return null;
    const key = name.toLowerCase();
    if (!rows.has(key)) rows.set(key, { name, given: 0, taken: 0, open: 0 });
    return rows.get(key)!;
  };
  for (const e of entries) {
    const d = e.details ?? {};
    if (e.action === 'take') {
      const r = row(e.actor_name);
      if (r) r.open += 1;
      continue;
    }
    if (e.action === 'roster_edit') {
      // An undo is recorded as the opposite move, and takes back what the edit counted.
      const [giver, taker, n] = d.undo ? [d.to, d.from, -1] : [d.from, d.to, 1];
      const from = row(giver);
      const to = row(taker);
      if (from) from.given += n;
      if (to) to[from ? 'taken' : 'open'] += n;
      continue;
    }
    if (e.action !== 'swap' && e.action !== 'accept_swap_request') continue;
    const from = row(d.from);
    const to = row(d.to);
    if (from) from.given += 1;
    if (to) to.taken += 1;
    if (e.action === 'accept_swap_request' && d.give_night) {
      if (to) to.given += 1;
      if (from) from.taken += 1;
    }
  }
  const total = (r: SwapBalance) => r.given + r.taken + r.open;
  return [...rows.values()].filter((r) => total(r) > 0).sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name, 'he'));
}
