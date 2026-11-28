import { describe, expect, it } from 'vitest';
import { bugReportText, feedbackPhone } from './feedback';

describe('feedbackPhone', () => {
  it('turns an Israeli number into the international form', () => {
    expect(feedbackPhone('050-1234567')).toBe('972501234567');
    expect(feedbackPhone('+972 50 123 4567')).toBe('972501234567');
    expect(feedbackPhone('00972501234567')).toBe('972501234567');
  });

  it('is null when not set', () => {
    expect(feedbackPhone('')).toBeNull();
    expect(feedbackPhone(undefined)).toBeNull();
  });
});

describe('bugReportText', () => {
  it('has the reporter and the device', () => {
    const text = bugReportText('דני', 'אייפון, בדפדפן');
    expect(text).toContain('שם: דני');
    expect(text).toContain('מכשיר: אייפון, בדפדפן');
  });
});
