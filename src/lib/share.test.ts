import { describe, expect, it } from 'vitest';
import { shiftOfNotice } from './share';

describe('shiftOfNotice', () => {
  it('reads the shift from the text when there is no link', () => {
    expect(
      shiftOfNotice({ url: null, title: 'אהרוני אמיתי מוכן/ה לקחת את המשמרת שלך: 2.12.2026 00:00-03:00', body: '' }),
    ).toEqual({ night: '2026-12-02', slot: 1 });
    expect(shiftOfNotice({ url: null, title: 'החילוף אושר', body: 'המשמרת ב-14.1.2027 03:00-06:00 רשומה עליך' })).toEqual({
      night: '2027-01-14',
      slot: 2,
    });
  });

  it('prefers the link, and is null without a shift', () => {
    expect(shiftOfNotice({ url: './?shift=2026-12-05_2', title: '2.12.2026 00:00-03:00', body: '' })).toEqual({
      night: '2026-12-05',
      slot: 2,
    });
    expect(shiftOfNotice({ url: null, title: 'התראת בדיקה', body: 'עובד' })).toBeNull();
  });
});
