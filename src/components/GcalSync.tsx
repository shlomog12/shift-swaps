import { useEffect, useState } from 'react';
import { israelToday } from '../lib/dates';
import { loadGis, removeAll, requestToken, setSyncEnabled, syncEnabled, validToken } from '../lib/gcalSync';
import { setSyncStatus, syncNow, useSyncStatus } from '../lib/useGcalSync';
import { useFeedback } from './Feedback';
import { CalendarIcon } from './Icons';

const time = (at: number) => new Date(at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });

/** Profile: my shifts straight into my Google Calendar, kept up to date by the app (no subscription delay). */
export function GcalSyncSection() {
  const status = useSyncStatus();
  const { confirm, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const on = syncEnabled() && status.state !== 'off';

  // Load Google's script ahead, so the sign-in popup opens straight from the tap.
  useEffect(() => {
    loadGis().catch(() => undefined);
  }, []);

  async function connect() {
    setBusy(true);
    try {
      await requestToken(true);
      setSyncEnabled(true);
      await syncNow(true);
      toast('המשמרות שלך מסונכרנות ליומן גוגל');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    const removeToo = await confirm({
      title: 'להפסיק את הסנכרון?',
      message: 'אפשר גם להסיר מהיומן את המשמרות הקרובות שהאפליקציה הוסיפה. משמרות שעברו נשארות.',
      confirmLabel: 'להפסיק ולהסיר מהיומן',
      cancelLabel: 'להפסיק ולהשאיר ביומן',
    });
    setBusy(true);
    try {
      if (removeToo) {
        const token = validToken() ?? (await requestToken(true));
        const n = await removeAll(token, israelToday());
        toast(n === 1 ? 'משמרת אחת הוסרה מהיומן' : `${n} משמרות הוסרו מהיומן`);
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSyncEnabled(false);
      setSyncStatus({ state: 'off' });
      setBusy(false);
    }
  }

  return (
    <section className="profile-section">
      <h3>סנכרון ליומן גוגל</h3>
      {!on ? (
        <>
          <p className="muted small">
            המשמרות שלך נכנסות ישירות ליומן הגוגל שלך ומתעדכנות מיד: כשהחלפת, לקחת או מסרת משמרת. שינויים שאחרים
            עשו בזמן שהאפליקציה סגורה נכנסים ברגע שפותחים אותה. ההרשאה נשמרת רק בדפדפן הזה, לא בשרת.
          </p>
          <p className="muted small">
            רק לצפייה: את המשמרות משנים באפליקציה. שינוי או מחיקה של אירוע ביומן לא משנים את המשמרת, והאפליקציה
            מחזירה את האירוע כמו שהוא.
          </p>
          <button className="primary" disabled={busy} onClick={connect}>
            <CalendarIcon size={18} /> חיבור ליומן גוגל
          </button>
        </>
      ) : (
        <>
          {status.state === 'working' && <p className="small">מסנכרן…</p>}
          {status.state === 'synced' && (
            <p className="success small">
              מסונכרן. עודכן לאחרונה ב־{time(status.at)}
              {status.changes > 0 ? ` (${status.changes} שינויים)` : ''}.
            </p>
          )}
          {status.state === 'needs-login' && (
            <p className="warning-note small">
              צריך להתחבר שוב לגוגל כדי להמשיך לסנכרן (למשל אחרי יציאה מחשבון הגוגל בדפדפן הזה).
            </p>
          )}
          {status.state === 'error' && <p className="error small">הסנכרון נכשל: {status.message}</p>}
          <div className="row wrap">
            {status.state === 'needs-login' || status.state === 'error' ? (
              <button className="primary small" disabled={busy} onClick={connect}>
                התחברות מחדש לגוגל
              </button>
            ) : (
              <button className="small" disabled={busy || status.state === 'working'} onClick={() => void syncNow(true)}>
                סנכרון עכשיו
              </button>
            )}
            <button className="small" disabled={busy} onClick={turnOff}>
              הפסקת הסנכרון
            </button>
          </div>
          <p className="muted small">
            אם הוספת קודם את המשמרות כמנוי (היומן "שמירות"), כדאי להסיר אותו מגוגל, כדי שהמשמרות לא יופיעו פעמיים.
          </p>
        </>
      )}
    </section>
  );
}
