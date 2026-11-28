import { describe, expect, it } from 'vitest';
import { israelLocal, notEnded, planSync, shiftEvent } from './gcalSync';
import type { Shift } from './types';

const shift = (night: string, slot: 1 | 2, swap = false): Shift =>
  ({ night, slot, assignee: 'גליק', swap_requested: swap, updated_at: '' }) as Shift;

describe('shiftEvent', () => {
  it('is the shift in Israel time, keyed by night and slot', () => {
    const e = shiftEvent(shift('2026-12-02', 2), 'https://x');
    expect(e).toMatchObject({ key: '2026-12-02_2', start: '2026-12-02T03:00:00', end: '2026-12-02T06:00:00' });
    expect(e.summary).toBe('שמירה 03:00–06:00');
  });

  it('says when a swap request is open', () => {
    expect(shiftEvent(shift('2026-12-02', 1, true), 'https://x').summary).toBe('שמירה 00:00–03:00 · בקשת חילוף');
  });
});

describe('planSync', () => {
  const wanted = [shiftEvent(shift('2026-12-02', 1), 'l'), shiftEvent(shift('2026-12-05', 2), 'l')];

  it('adds new shifts, updates changed text and removes shifts no longer mine', () => {
    const old = shiftEvent(shift('2026-12-02', 1, true), 'l');
    const existing = [
      { id: 'a', ...old },
      { id: 'b', ...shiftEvent(shift('2026-12-03', 1), 'l') },
    ];
    const plan = planSync(existing, wanted);
    expect(plan.add.map((e) => e.key)).toEqual(['2026-12-05_2']);
    expect(plan.change.map((c) => c.id)).toEqual(['a']);
    expect(plan.remove).toEqual(['b']);
  });

  it('does nothing when the calendar is already right', () => {
    const existing = wanted.map((e, i) => ({ id: String(i), ...e }));
    expect(planSync(existing, wanted)).toEqual({ add: [], change: [], remove: [] });
  });
});

describe('israelLocal', () => {
  it('reads any offset as Israel time', () => {
    expect(israelLocal('2026-12-02T03:00:00+02:00')).toBe('2026-12-02T03:00:00');
    expect(israelLocal('2026-12-02T01:00:00Z')).toBe('2026-12-02T03:00:00');
    expect(israelLocal(undefined)).toBe('');
  });
});

describe('planSync, edits in the calendar', () => {
  it('puts back an event whose time was moved', () => {
    const e = shiftEvent(shift('2026-12-02', 1), 'l');
    const plan = planSync([{ id: 'a', ...e, start: '2026-12-02T05:00:00' }], [e]);
    expect(plan.change.map((c) => c.id)).toEqual(['a']);
  });

  it('adds back an event that was deleted', () => {
    const e = shiftEvent(shift('2026-12-02', 1), 'l');
    expect(planSync([], [e]).add).toHaveLength(1);
  });
});

describe('notEnded', () => {
  it('keeps a shift in progress and drops one that ended', () => {
    const e = shiftEvent(shift('2026-12-02', 1), 'l'); // 00:00-03:00 Israel = 22:00-01:00 UTC
    expect(notEnded(e, new Date('2026-12-01T23:00:00Z'))).toBe(true); // 01:00 in Israel, in progress
    expect(notEnded(e, new Date('2026-12-02T01:30:00Z'))).toBe(false); // 03:30 in Israel, over
  });
});
