import { describe, expect, it } from 'vitest';
import { editText, peopleToTell, rebase, setChange, withDraft, type RosterChange } from './rosterEdit';
import type { Shift } from './types';

const shift = (night: string, slot: 1 | 2, assignee: string | null, swap_requested = false): Shift => ({
  night,
  slot,
  assignee,
  swap_requested,
  updated_at: '',
});
const A = shift('2027-01-03', 1, 'דני');
const B = shift('2027-01-05', 2, 'יוסי', true);
const C = shift('2027-01-07', 1, 'אבי');

/** דני, יוסי and אבי swap in a circle. */
const triangle = [
  [C, 'דני'],
  [A, 'יוסי'],
  [B, 'אבי'],
].reduce<RosterChange[]>((d, [s, n]) => setChange(d, s as Shift, n as string), []);

describe('roster edit draft', () => {
  it('keeps the changes by date, with the open request it closes', () => {
    expect(triangle.map((c) => [c.from, c.to, c.closesRequest])).toEqual([
      ['דני', 'יוסי', false],
      ['יוסי', 'אבי', true],
      ['אבי', 'דני', false],
    ]);
  });

  it('replaces an earlier choice, and drops a shift put back to its guard', () => {
    expect(setChange(triangle, A, 'אבי')[0]).toMatchObject({ from: 'דני', to: 'אבי' });
    expect(setChange(triangle, A, 'דני')).toHaveLength(2);
  });

  it('shows the roster as it will be', () => {
    expect(withDraft([A, C], [triangle[0]])).toEqual([{ ...A, assignee: 'יוסי', before: 'דני' }, C]);
  });

  it('marks what someone else changed, and drops what is already so', () => {
    const now = [shift(A.night, 1, 'רון'), shift(B.night, 2, 'אבי'), C];
    expect(rebase(triangle, now)).toEqual([{ ...triangle[0], from: 'רון', staleFrom: 'דני' }, triangle[2]]);
  });

  it('tells everyone involved but the editor, each once', () => {
    expect(peopleToTell(triangle, (n) => n === 'אבי')).toEqual(['דני', 'יוסי']);
  });

  it('writes one message with all of a person’s changes', () => {
    const text = editText(triangle, 'דני', 'LINK').replace(/[\u2060\u2066\u2069]/g, '');
    expect(text).toBe(
      'היי דני, עדכנתי את סידור המשמרות לפי מה שסגרנו:\n' +
        '• ראשון 00:00–03:00 (3.1) עבר ליוסי\n' +
        '• חמישי 00:00–03:00 (7.1) עכשיו שלך, במקום אבי\nLINK',
    );
  });
});
