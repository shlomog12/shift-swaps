import { describe, expect, it } from 'vitest';
import { resetToPlan } from './resetSwaps';
import type { Shift } from './types';

const shift = (night: string, slot: 1 | 2, planned: string | null, actual: string | null): Shift => ({
  night,
  slot,
  assignee: actual,
  planned_assignee: planned,
  swap_requested: false,
  updated_at: '',
});

describe('resetToPlan', () => {
  const now = new Date('2026-12-10T12:00:00Z');

  it('puts swapped future shifts back and leaves the rest', () => {
    const { changes, rows } = resetToPlan(
      [
        shift('2026-12-27', 1, 'דנה', 'דנה'),
        shift('2026-12-27', 2, 'בן יאיר', 'גליק'),
        shift('2026-12-28', 1, 'רון', 'רון'),
        shift('2026-12-28', 2, null, 'מיכל'),
      ],
      now,
    );
    expect(changes).toEqual([
      { night: '2026-12-27', slot: 2, actual: 'גליק', planned: 'בן יאיר' },
      { night: '2026-12-28', slot: 2, actual: 'מיכל', planned: null },
    ]);
    expect(rows).toEqual([
      { night: '2026-12-27', slot1: 'דנה', slot2: 'בן יאיר' },
      { night: '2026-12-28', slot1: 'רון', slot2: null },
    ]);
  });

  it('does not touch shifts that already started', () => {
    const { changes } = resetToPlan([shift('2026-12-05', 1, 'בן יאיר', 'גליק')], now);
    expect(changes).toEqual([]);
  });

  it('ignores a name differing only in case', () => {
    expect(resetToPlan([shift('2026-12-27', 1, 'Avi', 'avi')], now).changes).toEqual([]);
  });
});
