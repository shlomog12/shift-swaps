import { describe, expect, it } from 'vitest';
import { swapBalances } from './balance';
import type { AuditEntry } from './types';

const entry = (action: string, details: Record<string, unknown>, actor = 'x'): AuditEntry => ({
  id: 1,
  at: '2026-11-20T10:00:00Z',
  actor_id: null,
  actor_name: actor,
  action,
  night: '2026-12-01',
  slot: 1,
  details,
});

describe('swapBalances', () => {
  it('counts hand-overs, exchanges both ways, and open shifts taken', () => {
    const rows = swapBalances([
      entry('swap', { from: 'דני', to: 'רון' }),
      entry('accept_swap_request', { from: 'דני', to: 'רון', give_night: '2026-12-05' }),
      entry('take', {}, 'רון'),
    ]);
    expect(rows.find((r) => r.name === 'דני')).toEqual({ name: 'דני', given: 2, taken: 1, open: 0 });
    expect(rows.find((r) => r.name === 'רון')).toEqual({ name: 'רון', given: 1, taken: 2, open: 1 });
  });

  it('counts roster edits, and an undo takes them back', () => {
    const edit = entry('roster_edit', { from: 'דני', to: 'רון', undo: false });
    const filled = entry('roster_edit', { from: null, to: 'אבי', undo: false });
    expect(swapBalances([edit, filled])).toEqual([
      { name: 'אבי', given: 0, taken: 0, open: 1 },
      { name: 'דני', given: 1, taken: 0, open: 0 },
      { name: 'רון', given: 0, taken: 1, open: 0 },
    ]);
    const undone = [
      entry('roster_edit', { from: 'רון', to: 'דני', undo: true }),
      entry('roster_edit', { from: 'אבי', to: null, undo: true }),
    ];
    expect(swapBalances([edit, filled, ...undone])).toEqual([]);
  });
});
