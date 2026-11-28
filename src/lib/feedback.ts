import { isIos, isStandalone } from './pwa';

/**
 * The app owner's WhatsApp number for bug reports and feature requests, from VITE_FEEDBACK_PHONE (a GitHub
 * repository variable at build time). 050-1234567 and +972 50 123 4567 both work. Without it, WhatsApp opens
 * the chat picker instead.
 */
export function feedbackPhone(raw = import.meta.env.VITE_FEEDBACK_PHONE as string | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) return digits.slice(2);
  if (/^0\d{8,9}$/.test(digits)) return `972${digits.slice(1)}`;
  return digits;
}

/** A short description of the device, so a report says where it happened. */
export function deviceLine(ua = navigator.userAgent): string {
  const device = isIos() ? 'אייפון' : /Android/i.test(ua) ? 'אנדרואיד' : 'מחשב';
  return `${device}, ${isStandalone() ? 'אפליקציה מותקנת' : 'בדפדפן'}`;
}

export function bugReportText(name: string, device: string): string {
  return (
    'דיווח על באג באפליקציית המשמרות\n\n' +
    'מה קרה:\n\n\n' +
    'מה ציפיתי שיקרה:\n\n\n' +
    'איפה באפליקציה (לשונית / מסך):\n\n\n' +
    `—\nשם: ${name}\nמכשיר: ${device}\n(צילום מסך יעזור מאוד)`
  );
}

export function featureRequestText(name: string): string {
  return (
    "בקשה לפיצ'ר באפליקציית המשמרות\n\n" +
    'מה הייתי רוצה שיהיה:\n\n\n' +
    'למה זה יעזור:\n\n\n' +
    `—\nשם: ${name}`
  );
}
