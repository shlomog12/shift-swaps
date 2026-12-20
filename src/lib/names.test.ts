import { describe, expect, it } from 'vitest';
import { inactiveName, likelyDuplicates, mergeClashes, nameStats } from './names';
import type { Shift } from './types';

const shift = (night: string, slot: 1 | 2, assignee: string | null, planned: string | null = assignee): Shift => ({
  night,
  slot,
  assignee,
  planned_assignee: planned,
  swap_requested: false,
  updated_at: '',
});

describe('nameStats', () => {
  it('counts shifts with the name now or in the original, once each', () => {
    const stats = nameStats(
      [
        { name: 'משה', claimed: true },
        { name: 'משה כהן', claimed: false },
      ],
      [
        shift('2026-12-01', 1, 'משה'),
        shift('2026-12-01', 2, 'משה כהן', 'משה'), // swapped since
        shift('2026-12-20', 1, 'משה כהן'),
      ],
      '2026-12-14',
    );
    expect(stats).toEqual([
      { name: 'משה', claimed: true, shifts: 2, upcoming: 0, lastNight: '2026-12-01' },
      { name: 'משה כהן', claimed: false, shifts: 2, upcoming: 1, lastNight: '2026-12-20' },
    ]);
  });
});

describe('inactiveName', () => {
  const stat = (claimed: boolean, upcoming: number) => ({ name: 'א', claimed, shifts: 3, upcoming, lastNight: '2026-10-08' });
  it('is a name with no shift ahead and no account', () => {
    expect(inactiveName(stat(false, 0))).toBe(true);
    expect(inactiveName(stat(false, 2))).toBe(false);
    expect(inactiveName(stat(true, 0))).toBe(false);
  });
});

describe('likelyDuplicates', () => {
  const stat = (name: string, claimed = false, shifts = 1) => ({ name, claimed, shifts, upcoming: 0, lastNight: null });

  it('pairs a name with its longer form, once, merging away the one without an account', () => {
    const pairs = likelyDuplicates([stat('משה', true, 5), stat('משה כהן', false, 9), stat('יוסי')]);
    expect(pairs.map(([a, b]) => [a.name, b.name])).toEqual([['משה כהן', 'משה']]);
  });

  it('without accounts, merges away the one with fewer shifts', () => {
    const pairs = likelyDuplicates([stat('דניאל', false, 2), stat('דנייאל', false, 1)]);
    expect(pairs.map(([a, b]) => [a.name, b.name])).toEqual([['דנייאל', 'דניאל']]);
  });

  it('never pairs two accounts', () => {
    expect(likelyDuplicates([stat('משה', true), stat('משה כהן', true)])).toEqual([]);
  });
});

describe('mergeClashes', () => {
  it('finds nights where both shifts would be the same person', () => {
    const shifts = [
      shift('2026-12-01', 1, 'משה'),
      shift('2026-12-01', 2, 'משה כהן'),
      shift('2026-12-02', 1, 'משה כהן'),
      shift('2026-12-02', 2, 'יוסי'),
      shift('2026-12-03', 1, 'יוסי', 'משה'),
      shift('2026-12-03', 2, 'משה כהן', 'משה כהן'), // a clash in the original roster
    ];
    expect(mergeClashes(shifts, 'משה כהן', 'משה')).toEqual(['2026-12-01', '2026-12-03']);
  });
});
