import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { connectServer, loadGis, removeAll, requestToken, setSyncEnabled, syncEnabled, validToken } from '../lib/gcalSync';
import { useQuery, useRefresh } from '../lib/hooks';
import { setSyncStatus, syncNow, useSyncStatus } from '../lib/useGcalSync';
import { useFeedback } from './Feedback';
import { CalendarIcon } from './Icons';

const time = (at: number) => new Date(at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });

/**
 * Profile: my shifts straight into my Google Calendar. With the server sync set up (the gcal function and its
 * migration), the server keeps the calendar up to date also while the app is closed; before that, the browser
 * does it while the app is open.
 */
export function GcalSyncSection() {
  const server = useQuery(api.myGcalStatus, []);
  if (server.loading && server.data === undefined) return null;
  return server.data ? <ServerGcalSync status={server.data} /> : <BrowserGcalSync />;
}

type ServerStatus = NonNullable<Awaited<ReturnType<typeof api.myGcalStatus>>>;

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

function ServerGcalSync({ status }: { status: ServerStatus }) {
  const { confirm, toast } = useFeedback();
  const { refresh } = useRefresh();
  const [busy, setBusy] = useState(false);
  const revoked = status.last_error === 'revoked';

  useEffect(() => {
    loadGis().catch(() => undefined);
  }, []);

  async function work(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      refresh();
    }
  }

  const connect = () =>
    work(async () => {
      const result = await connectServer(api.gcal);
      if (result === 'retry') toast('גוגל צריך אישור נוסף. לוחצים שוב על "חיבור ליומן גוגל" ומאשרים.', 'info');
      else toast('מחובר. היומן יתעדכן מעכשיו גם כשהאפליקציה סגורה');
    });

  const syncNowServer = () =>
    work(async () => {
      const r = await api.gcal({ action: 'sync' });
      if (r.error) throw new Error(r.error === 'revoked' ? 'הגישה לגוגל בוטלה. צריך להתחבר מחדש.' : r.error);
      toast(r.changes ? `היומן עודכן (${r.changes} שינויים)` : 'היומן כבר מעודכן');
    });

  const disconnect = () =>
    work(async () => {
      const removeEvents = await confirm({
        title: 'לנתק את היומן?',
        message: 'האפליקציה תפסיק לעדכן את היומן, וההרשאה תבוטל גם אצל גוגל. אפשר גם למחוק את היומן "שמירות" מגוגל.',
        confirmLabel: 'לנתק ולמחוק את "שמירות"',
        cancelLabel: 'לנתק ולהשאיר ביומן',
      });
      const r = await api.gcal({ action: 'disconnect', removeEvents });
      if (r.error) throw new Error(r.error);
      toast(removeEvents && r.removed ? 'נותק, והיומן "שמירות" נמחק' : 'היומן נותק');
    });

  return (
    <section className="profile-section">
      <h3>סנכרון ליומן גוגל</h3>
      {!status.connected ? (
        <>
          <p className="muted small">
            המשמרות שלך נכנסות ליומן נפרד בשם "שמירות" בגוגל קלנדר ומתעדכנות תוך שניות מכל שינוי, גם כשהאפליקציה
            סגורה (למשל כשמנהל משבץ אותך או כשמישהו מאשר חילוף איתך). לאפליקציה יש גישה רק ליומן הזה, לא לשום דבר
            אחר ביומן שלך. ההרשאה נשמרת בשרת, סגורה לכולם, ואפשר לנתק בכל רגע.
          </p>
          {syncEnabled() && (
            <p className="small warning-note">
              כרגע היומן מתעדכן רק כשהאפליקציה פתוחה. כדי שיתעדכן גם כשהיא סגורה, מתחברים כאן מחדש.
            </p>
          )}
          <button className="primary" disabled={busy} onClick={connect}>
            <CalendarIcon size={18} /> חיבור ליומן גוגל
          </button>
        </>
      ) : (
        <>
          <p className={revoked || status.last_error ? 'small' : 'success small'}>
            מחובר{status.google_email ? <> ל־<span className="ltr-inline">{status.google_email}</span></> : ''}.
            {status.last_sync_at && ` עודכן לאחרונה ב־${dateTime(status.last_sync_at)}.`}
          </p>
          {revoked && (
            <p className="warning-note small">הגישה ליומן בוטלה בחשבון הגוגל. כדי להמשיך לסנכרן צריך להתחבר מחדש.</p>
          )}
          {status.last_error && !revoked && <p className="error small">הסנכרון האחרון נכשל: {status.last_error}</p>}
          <div className="row wrap">
            {revoked ? (
              <button className="primary small" disabled={busy} onClick={connect}>
                התחברות מחדש לגוגל
              </button>
            ) : (
              <button className="small" disabled={busy} onClick={syncNowServer}>
                סנכרון עכשיו
              </button>
            )}
            <button className="small" disabled={busy} onClick={disconnect}>
              ניתוק
            </button>
          </div>
        </>
      )}
      <p className="muted small">
        רק לצפייה: את המשמרות משנים באפליקציה. שינוי או מחיקה של אירוע ביומן לא משנים את המשמרת, והאפליקציה מחזירה
        את האירוע כמו שהוא (כשפותחים את האפליקציה, ובכל מקרה פעם ביום). אם הוספת קודם את המשמרות כמנוי, כדאי להסיר את המנוי מגוגל, כדי שלא יהיו שני יומנים
        כפולים.
      </p>
    </section>
  );
}

/** Before the server sync is set up: the browser keeps the calendar up to date while the app is open. */
function BrowserGcalSync() {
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
      message: 'אפשר גם למחוק מגוגל את היומן "שמירות" שהאפליקציה יצרה.',
      confirmLabel: 'להפסיק ולמחוק את "שמירות"',
      cancelLabel: 'להפסיק ולהשאיר ביומן',
    });
    setBusy(true);
    try {
      if (removeToo) {
        const token = validToken() ?? (await requestToken(true));
        const n = await removeAll(token);
        toast(n ? 'היומן "שמירות" נמחק' : 'הסנכרון הופסק');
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
            המשמרות שלך נכנסות ליומן נפרד בשם "שמירות" בגוגל קלנדר ומתעדכנות מיד: כשהחלפת, לקחת או מסרת משמרת.
            שינויים שאחרים עשו בזמן שהאפליקציה סגורה נכנסים ברגע שפותחים אותה. לאפליקציה יש גישה רק ליומן הזה.
            ההרשאה נשמרת רק בדפדפן הזה, לא בשרת.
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
            אם הוספת קודם את המשמרות כמנוי, כדאי להסיר את המנוי מגוגל, כדי שלא יהיו שני יומנים כפולים.
          </p>
        </>
      )}
    </section>
  );
}
