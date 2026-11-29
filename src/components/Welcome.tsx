import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { connectServer, loadGis, requestToken, setSyncEnabled, syncEnabled } from '../lib/gcalSync';
import { useFocusTrap } from '../lib/focusTrap';
import { useQuery, useRefresh } from '../lib/hooks';
import { enablePush, pushState, type PushState } from '../lib/push';
import { isIos, isStandalone, useInstall } from '../lib/pwa';
import { syncNow } from '../lib/useGcalSync';
import { useFeedback } from './Feedback';
import { ShareIosIcon } from './Icons';
import { PhoneForm } from './MyPhone';

const DONE_KEY = 'welcome-done';

/** Whether the welcome checklist was already closed in this browser. */
export function welcomeDone(): boolean {
  return localStorage.getItem(DONE_KEY) === 'yes';
}

/**
 * Once, right after choosing a name (or after this was added, for everyone once): the few things worth setting
 * up, each with its own button and a ✓ when done. Can be skipped; it is also reachable from the profile.
 */
export function WelcomeSheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  const { toast } = useFeedback();
  const { refresh } = useRefresh();
  const { canInstall, install } = useInstall();
  const phone = useQuery(api.myPhone, []);
  const gcal = useQuery(api.myGcalStatus, []);
  const [push, setPush] = useState<PushState | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    pushState().then(setPush, () => setPush('unsupported'));
    loadGis().catch(() => undefined);
  }, []);

  function close() {
    localStorage.setItem(DONE_KEY, 'yes');
    onClose();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  async function work(name: string, task: () => Promise<void>) {
    setBusy(name);
    try {
      await task();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
      refresh();
    }
  }

  const calendarOn = gcal.data ? gcal.data.connected : syncEnabled();
  const connectCalendar = () =>
    work('calendar', async () => {
      if (gcal.data) {
        // The server keeps the calendar up to date, also while the app is closed.
        const result = await connectServer(api.gcal);
        if (result === 'retry') toast('גוגל צריך אישור נוסף. לוחצים שוב ומאשרים.', 'info');
        else toast('היומן "שמירות" נוסף לגוגל קלנדר שלך');
      } else {
        await requestToken(true);
        setSyncEnabled(true);
        await syncNow(true);
        toast('היומן "שמירות" נוסף לגוגל קלנדר שלך');
      }
    });

  const installed = isStandalone();
  const showInstall = installed || canInstall || isIos();

  return (
    <div className="sheet-backdrop" onClick={close}>
      <div
        ref={ref}
        className="sheet welcome"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <div>
            <h2 id="welcome-title">ברוכים הבאים!</h2>
            <p className="muted small">כמה דברים קצרים שכדאי להגדיר. אפשר לדלג, ולחזור לזה בכל רגע מהפרופיל.</p>
          </div>
          <button className="icon" aria-label="סגירה" onClick={close}>
            ✕
          </button>
        </header>

        <ul className="welcome-list">
          <Step
            done={Boolean(phone.data)}
            title="מספר טלפון"
            detail="כדי שיוכלו לשלוח לך הודעה בוואטסאפ ישר, למשל על חילוף."
            action={
              !phone.data && !phoneOpen ? (
                <button className="small" onClick={() => setPhoneOpen(true)}>
                  הוספה
                </button>
              ) : null
            }
          >
            {phoneOpen && !phone.data && <PhoneForm current={null} onSaved={() => setPhoneOpen(false)} />}
          </Step>

          {push !== 'unsupported' && push !== null && (
            <Step
              done={push === 'on'}
              title="התראות לטלפון"
              detail="כשמתנדבים למשמרת שלך, כשמאשרים לך חילוף, ותזכורת בערב שלפני משמרת."
              action={
                push === 'off' ? (
                  <button
                    className="small"
                    disabled={busy !== null}
                    onClick={() =>
                      work('push', async () => {
                        await enablePush();
                        setPush('on');
                        toast('ההתראות הופעלו במכשיר הזה');
                      })
                    }
                  >
                    הפעלה
                  </button>
                ) : null
              }
            >
              {push === 'needs-install' && (
                <p className="small warning-note">באייפון התראות עובדות רק אחרי התקנה במסך הבית (השלב האחרון כאן).</p>
              )}
              {push === 'blocked' && (
                <p className="small warning-note">ההתראות חסומות בהגדרות הדפדפן לאתר הזה. אפשר לאפשר אותן שם ולרענן.</p>
              )}
            </Step>
          )}

          <Step
            done={calendarOn}
            title="יומן גוגל"
            detail='המשמרות שלך ביומן נפרד בשם "שמירות", מתעדכן לבד. רק לצפייה.'
            action={
              !calendarOn ? (
                <button className="small" disabled={busy !== null} onClick={connectCalendar}>
                  {busy === 'calendar' ? 'מתחבר…' : 'חיבור'}
                </button>
              ) : null
            }
          />

          {showInstall && (
            <Step
              done={installed}
              title="התקנה במסך הבית"
              detail="אייקון בטלפון, פתיחה במסך מלא."
              action={
                !installed && canInstall ? (
                  <button className="small" onClick={() => install().then((ok) => ok && toast('האפליקציה הותקנה'))}>
                    התקנה
                  </button>
                ) : null
              }
            >
              {!installed && !canInstall && isIos() && (
                <p className="small">
                  בספארי: כפתור השיתוף <ShareIosIcon /> ואז <strong>"הוספה למסך הבית"</strong>.
                </p>
              )}
            </Step>
          )}
        </ul>

        <div className="dialog-buttons">
          <button className="primary" onClick={close}>
            סיום
          </button>
        </div>
      </div>
    </div>
  );
}

function Step({
  done,
  title,
  detail,
  action,
  children,
}: {
  done: boolean;
  title: string;
  detail: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={done ? 'welcome-step done' : 'welcome-step'}>
      <span className="welcome-check" aria-hidden="true">
        {done ? '✓' : ''}
      </span>
      <span className="welcome-body">
        <strong>{title}</strong>
        <span className="muted small">{detail}</span>
        {children}
      </span>
      <span className="welcome-action">{done ? <span className="success small">מוגדר</span> : action}</span>
    </li>
  );
}
