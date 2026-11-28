import { isIos, isStandalone } from './pwa';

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
