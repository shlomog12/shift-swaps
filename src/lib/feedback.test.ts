import { describe, expect, it } from 'vitest';
import { bugReportText } from './feedback';

describe('bugReportText', () => {
  it('has the reporter and the device', () => {
    const text = bugReportText('דני', 'אייפון, בדפדפן');
    expect(text).toContain('שם: דני');
    expect(text).toContain('מכשיר: אייפון, בדפדפן');
  });
});
