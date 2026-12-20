import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATE, fillTemplate, reminderNight, reminderOfUrl } from './guardReminder';

describe('fillTemplate', () => {
  it('fills every placeholder with plain text', () => {
    const text = fillTemplate('{שם} · {לילה} · {שעות} · {יום} · {תאריך}', { name: 'כהן', night: '2026-12-03', slot: 2 });
    expect(text).toBe('כהן · הלילה שבין רביעי לחמישי · 03:00\u200e–\u200e06:00 · חמישי · 3.12.2026');
    expect(text).not.toMatch(/[\u2060\u2066-\u2069]/);
  });

  it('keeps unknown placeholders as written', () => {
    expect(fillTemplate('היי {שם} {משהו}', { name: 'לוי', night: '2026-12-03', slot: 1 })).toBe('היי לוי {משהו}');
  });

  it('uses the default message when the template is empty', () => {
    const text = fillTemplate('  ', { name: 'לוי', night: '2026-12-03', slot: 1 });
    expect(text).toBe(fillTemplate(DEFAULT_TEMPLATE, { name: 'לוי', night: '2026-12-03', slot: 1 }));
    expect(text).toContain('לוי');
    expect(text).toContain('00:00\u200e–\u200e03:00');
  });
});

describe('reminderNight', () => {
  // Israel is UTC+2 in December.
  it('is the coming night in the evening and in the morning', () => {
    expect(reminderNight(new Date('2026-12-02T18:00:00Z'))).toBe('2026-12-03');
    expect(reminderNight(new Date('2026-12-02T05:00:00Z'))).toBe('2026-12-03');
  });

  it('is the night under way after midnight', () => {
    expect(reminderNight(new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-03');
    expect(reminderNight(new Date('2026-12-03T02:00:00Z'))).toBe('2026-12-03');
  });
});

describe('reminderOfUrl', () => {
  it('reads the night from a notice link', () => {
    expect(reminderOfUrl('./?remind=2026-12-03')).toBe('2026-12-03');
    expect(reminderOfUrl('./?tab=admin')).toBeNull();
    expect(reminderOfUrl(null)).toBeNull();
  });
});
