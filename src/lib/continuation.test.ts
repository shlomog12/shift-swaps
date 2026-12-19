import { describe, expect, it } from 'vitest';
import {
  addMonths,
  defaultContinuationRange,
  generateContinuation,
  generateRotation,
  nightsForCycles,
  rotationLine,
  rotationQueue,
} from './continuation';
import { addDays } from './dates';
import type { Shift } from './types';

const shift = (night: string, slot: 1 | 2, planned: string | null, actual: string | null = planned): Shift => ({
  night,
  slot,
  assignee: actual,
  planned_assignee: planned,
  swap_requested: false,
  updated_at: '',
});

/** Ten nights, four people taking turns, from 1.12.2026 (a Tuesday). */
function source(): Shift[] {
  const people = ['אבי', 'דנה', 'רון', 'מיכל'];
  const out: Shift[] = [];
  for (let i = 0; i < 10; i++) {
    const night = addDays('2026-12-01', i);
    out.push(shift(night, 1, people[(i * 2) % 4]), shift(night, 2, people[(i * 2 + 1) % 4]));
  }
  return out;
}

const base = { from: '2026-12-01', to: '2026-12-10', start: '2026-12-11', swapSlots: false, changes: [] };
const count = (rows: ReturnType<typeof generateContinuation>, name: string) =>
  rows.reduce((n, r) => n + (r.slot1 === name ? 1 : 0) + (r.slot2 === name ? 1 : 0), 0);

describe('next roster', () => {
  it('continues in the same order from the original, not from swaps', () => {
    const shifts = source();
    shifts[0] = shift('2026-12-01', 1, 'אבי', 'רון'); // swapped since: the original still says אבי
    const rows = generateContinuation(shifts, base);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toEqual({ night: '2026-12-11', slot1: 'אבי', slot2: 'דנה' });
    expect(rows[9].night).toBe('2026-12-20');
  });

  it('swaps the first and second shifts', () => {
    const rows = generateContinuation(source(), { ...base, swapSlots: true });
    expect(rows[0]).toEqual({ night: '2026-12-11', slot1: 'דנה', slot2: 'אבי' });
  });

  it('replaces a person', () => {
    const rows = generateContinuation(source(), { ...base, changes: [{ kind: 'replace', from: 'רון', to: 'שירה' }] });
    expect(count(rows, 'רון')).toBe(0);
    expect(count(rows, 'שירה')).toBe(5);
  });

  it('leaves a leaver\'s shifts open for the admin to fill', () => {
    const rows = generateContinuation(source(), { ...base, changes: [{ kind: 'remove', name: 'רון' }] });
    expect(count(rows, 'רון')).toBe(0);
    expect(rows.filter((r) => r.slot1 === null || r.slot2 === null)).toHaveLength(5);
    expect(count(rows, 'אבי')).toBe(5); // nobody else gets them automatically
  });
});

/** `people` taking turns, two a night, for `nights` nights from `start`, in the original roster. */
function turns(people: string[], start: string, nights: number, offset = 0): Shift[] {
  const out: Shift[] = [];
  for (let i = 0; i < nights; i++) {
    const night = addDays(start, i);
    out.push(
      shift(night, 1, people[(offset + i * 2) % people.length]),
      shift(night, 2, people[(offset + i * 2 + 1) % people.length]),
    );
  }
  return out;
}

const fifty = Array.from({ length: 50 }, (_, i) => `p${i + 1}`);
const tally = (rows: ReturnType<typeof generateContinuation>) => {
  const out = new Map<string, number>();
  for (const r of rows) for (const n of [r.slot1, r.slot2]) if (n) out.set(n, (out.get(n) ?? 0) + 1);
  return out;
};
const rot = { from: '2026-12-01', to: '2026-12-30', start: '2026-12-31', end: '2027-01-29', alternateSlots: false, changes: [], joiners: [] };

describe('rotationQueue', () => {
  it('puts first whoever served longest ago', () => {
    // 4 people, 3 nights: אבי דנה | רון מיכל | אבי דנה. Next: רון, מיכל, אבי, דנה.
    expect(rotationQueue(source(), '2026-12-01', '2026-12-03')).toEqual(['רון', 'מיכל', 'אבי', 'דנה']);
  });

  it('has everyone once, even someone who was on twice by mistake', () => {
    const order = ['אבי', 'משה', 'דוד', 'יוסי', 'משה', 'חיים'];
    const shifts = order.map((name, i) => shift(addDays('2026-12-01', Math.floor(i / 2)), ((i % 2) + 1) as 1 | 2, name));
    expect(rotationQueue(shifts, '2026-12-01', '2026-12-03')).toEqual(['אבי', 'דוד', 'יוסי', 'משה', 'חיים']);
    // The next cycle (five shifts): each of them exactly once.
    const rows = generateRotation(shifts, { ...rot, from: '2026-12-01', to: '2026-12-03', start: '2026-12-04', end: '2026-12-06' });
    const cycle = rows.flatMap((r) => [r.slot1, r.slot2]).slice(0, 5);
    expect(cycle).toEqual(['אבי', 'דוד', 'יוסי', 'משה', 'חיים']);
  });

  it('follows the original roster, not swaps', () => {
    const shifts = source().slice(0, 2);
    shifts[1] = shift('2026-12-01', 2, 'דנה', 'רון');
    expect(rotationQueue(shifts, '2026-12-01', '2026-12-01')).toEqual(['אבי', 'דנה']);
  });
});

describe('rotation', () => {
  it('carries the turns on, so those with two shifts last month are not the same ones again', () => {
    // 50 people, 30 nights = 60 shifts: p1–p10 had two. A plain copy would give them two again.
    const shifts = turns(fifty, '2026-12-01', 30);
    const last = tally(shifts.map((s) => ({ night: s.night, slot1: s.assignee, slot2: null })));
    expect(last.get('p1')).toBe(2);
    expect(last.get('p11')).toBe(1);

    const rows = generateRotation(shifts, rot);
    expect(rows).toHaveLength(30);
    // The line goes on from p11: the continuation of the same rotation.
    expect(rows[0]).toEqual({ night: '2026-12-31', slot1: 'p11', slot2: 'p12' });
    expect(rows).toEqual(turns(fifty, '2026-12-31', 30, 10).reduce<ReturnType<typeof generateContinuation>>((out, s) => {
      if (s.slot === 1) out.push({ night: s.night, slot1: s.assignee, slot2: null });
      else out[out.length - 1].slot2 = s.assignee;
      return out;
    }, []));
    const now = tally(rows);
    expect(now.get('p1')).toBe(1);
    expect(now.get('p11')).toBe(2);
    // Over the two months (120 shifts, 50 people) everyone has two or three, and nobody has two months of two.
    const totals = fifty.map((p) => (last.get(p) ?? 0) + (now.get(p) ?? 0));
    expect(Math.min(...totals)).toBe(2);
    expect(Math.max(...totals)).toBe(3);
    expect(fifty.filter((p) => last.get(p) === 2 && now.get(p) === 2)).toEqual([]);

    // The plain copy repeats last month as it was.
    const copied = tally(generateContinuation(shifts, { from: rot.from, to: rot.to, start: rot.start, swapSlots: false, changes: [] }));
    expect(copied.get('p1')).toBe(2);
  });

  it('a leaver is out of the line and the others cover, with nothing left open', () => {
    const rows = generateRotation(source(), { ...rot, from: '2026-12-01', to: '2026-12-10', start: '2026-12-11', end: '2026-12-19', changes: [{ kind: 'remove', name: 'רון' }] });
    expect(count(rows, 'רון')).toBe(0);
    expect(rows.every((r) => r.slot1 && r.slot2)).toBe(true);
    expect([count(rows, 'אבי'), count(rows, 'דנה'), count(rows, 'מיכל')]).toEqual([6, 6, 6]);
  });

  it('a replacement takes the leaver\'s turn; a joiner joins at the end of the line', () => {
    const opts = { ...rot, from: '2026-12-01', to: '2026-12-10', start: '2026-12-11', end: '2026-12-15' };
    const replaced = generateRotation(source(), { ...opts, changes: [{ kind: 'replace', from: 'אבי', to: 'שירה' }] });
    expect(replaced[0]).toEqual({ night: '2026-12-11', slot1: 'שירה', slot2: 'דנה' });
    expect(count(replaced, 'אבי')).toBe(0);

    const joined = generateRotation(source(), { ...opts, joiners: ['שירה'] });
    expect(joined.slice(0, 3)).toEqual([
      { night: '2026-12-11', slot1: 'אבי', slot2: 'דנה' },
      { night: '2026-12-12', slot1: 'רון', slot2: 'מיכל' },
      { night: '2026-12-13', slot1: 'שירה', slot2: 'אבי' },
    ]);
  });

  it('without alternating, everyone keeps their hours', () => {
    const rows = generateRotation(source(), { ...rot, from: '2026-12-01', to: '2026-12-10', start: '2026-12-11', end: '2026-12-11' });
    expect(rows).toEqual([{ night: '2026-12-11', slot1: 'אבי', slot2: 'דנה' }]);
  });

  it('never puts one person on both shifts of a night', () => {
    const rows = generateRotation([shift('2026-12-01', 1, 'אבי')], { ...rot, from: '2026-12-01', to: '2026-12-01', start: '2026-12-02', end: '2026-12-03' });
    expect(rows).toEqual([
      { night: '2026-12-02', slot1: 'אבי', slot2: null },
      { night: '2026-12-03', slot1: 'אבי', slot2: null },
    ]);
  });

  it('is empty with nobody in the source', () => {
    expect(generateRotation([], rot)).toEqual([]);
  });
});

/** Each person's shifts of the night (1 or 2) in order: their last one in the old roster, then the new rows. */
function slotsByPerson(old: Shift[], rows: ReturnType<typeof generateContinuation>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const add = (name: string | null, slot: number) => name && out.set(name, [...(out.get(name) ?? []), slot]);
  for (const s of [...old].sort((a, b) => a.night.localeCompare(b.night) || a.slot - b.slot)) {
    if (s.planned_assignee) out.set(s.planned_assignee, [s.slot]);
  }
  for (const r of rows) {
    add(r.slot1, 1);
    add(r.slot2, 2);
  }
  return out;
}
const alternates = (slots: number[]) => slots.every((slot, i) => i === 0 || slot !== slots[i - 1]);

describe('alternating hours', () => {
  it('60 people: everyone on the other hours than last round', () => {
    const people = Array.from({ length: 60 }, (_, i) => `p${i + 1}`);
    const old = turns(people, '2026-12-01', 30);
    const rows = generateRotation(old, { ...rot, end: '2027-01-29', alternateSlots: true });
    for (const slots of slotsByPerson(old, rows).values()) expect(alternates(slots)).toBe(true);
  });

  it('several rounds in one roster: the hours change every round, with an even or odd number of people', () => {
    for (const people of [['א', 'ב', 'ג', 'ד'], ['א', 'ב', 'ג', 'ד', 'ה']]) {
      const old = turns(people, '2026-12-01', people.length);
      const rows = generateRotation(old, { ...rot, from: '2026-12-01', to: addDays('2026-12-01', people.length - 1), start: addDays('2026-12-01', people.length), end: addDays('2026-12-01', people.length * 4 - 1), alternateSlots: true });
      for (const slots of slotsByPerson(old, rows).values()) expect(alternates(slots)).toBe(true);
    }
  });

  it('two who had the same hours last time: the first in line gets the change', () => {
    // אבי and דנה both last had the first shift, and are next in line: they share the next night.
    const old = [
      shift('2026-12-01', 1, 'אבי'),
      shift('2026-12-01', 2, 'רון'),
      shift('2026-12-02', 1, 'דנה'),
      shift('2026-12-02', 2, 'מיכל'),
      shift('2026-12-03', 1, 'רון'),
      shift('2026-12-03', 2, 'מיכל'),
    ];
    const rows = generateRotation(old, { ...rot, from: '2026-12-01', to: '2026-12-03', start: '2026-12-04', end: '2026-12-04', alternateSlots: true });
    expect(rows).toEqual([{ night: '2026-12-04', slot1: 'דנה', slot2: 'אבי' }]);
  });

  it('a replacement carries on from the hours of the one they replace', () => {
    const old = [shift('2026-12-01', 1, 'אבי'), shift('2026-12-01', 2, 'דנה')];
    const rows = generateRotation(old, { ...rot, from: '2026-12-01', to: '2026-12-01', start: '2026-12-02', end: '2026-12-02', alternateSlots: true, changes: [{ kind: 'replace', from: 'אבי', to: 'שירה' }] });
    expect(rows).toEqual([{ night: '2026-12-02', slot1: 'דנה', slot2: 'שירה' }]);
  });
});

describe('cycles', () => {
  it('counts the nights for whole rounds', () => {
    expect(nightsForCycles(50, 1)).toBe(25);
    expect(nightsForCycles(50, 3)).toBe(75);
    expect(nightsForCycles(5, 1)).toBe(3); // the sixth shift opens the next round
    expect(nightsForCycles(5, 2)).toBe(5);
    expect(nightsForCycles(0, 3)).toBe(0);
  });

  it('three rounds of 50: everyone exactly three times', () => {
    const shifts = turns(fifty, '2026-12-01', 30);
    const end = addDays('2026-12-31', nightsForCycles(50, 3) - 1);
    const now = tally(generateRotation(shifts, { ...rot, end }));
    expect(fifty.every((p) => now.get(p) === 3)).toBe(true);
  });

  it('counts the people after leavers and joiners', () => {
    const line = rotationLine(['אבי', 'משה', 'דוד'], [{ kind: 'remove', name: 'משה' }, { kind: 'remove', name: '' }], ['אהרן', '']);
    expect(line).toEqual(['אבי', 'דוד', 'אהרן']);
  });
});

describe('defaultContinuationRange', () => {
  it('starts at the first empty night and runs three months, carrying on from the days right before', () => {
    const shifts = [
      shift('2026-12-01', 1, 'אבי'),
      shift('2026-12-01', 2, 'דנה'),
      shift('2026-12-02', 1, null), // one open shift: the night is still built
      shift('2026-12-02', 2, 'רון'),
      shift('2026-12-03', 1, null),
      shift('2026-12-03', 2, null), // nobody on it: not built yet
    ];
    const r = defaultContinuationRange(shifts, '2026-12-01')!;
    expect(r.start).toBe('2026-12-03');
    expect(r.end).toBe('2027-03-02');
    expect(r.to).toBe('2026-12-02');
    expect(r.from).toBe(addDays('2026-12-03', -90));
  });

  it('is null with no roster', () => {
    expect(defaultContinuationRange([], '2026-12-01')).toBeNull();
  });
});

describe('addMonths', () => {
  it('keeps the day, or the last day of a shorter month', () => {
    expect(addMonths('2026-12-03', 3)).toBe('2027-03-03');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
  });
});
