import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAction, useQuery } from '../lib/hooks';
import { disablePush, enablePush, pushState, syncPush, type PushState } from '../lib/push';
import { reminderTime } from '../lib/dates';
import { useFeedback } from './Feedback';

/** Profile: phone notifications on this device, a test, and the evening reminder before a shift. */
export function PushSection() {
  const settings = useQuery(() => api.myPushSettings().catch(() => undefined), []);
  const [state, setState] = useState<PushState | null>(null);
  const { busy, error, run } = useAction();
  const { toast } = useFeedback();
  const [testSent, setTestSent] = useState(false);

  useEffect(() => {
    pushState().then(setState, () => setState('unsupported'));
  }, []);

  // Before the notifications migration the functions do not exist: hide the section.
  if (settings.data === undefined || state === null) return null;
  const reminders = settings.data?.reminders ?? true;

  return (
    <section className="profile-section">
      <h3>התראות לטלפון</h3>
      <p className="muted small">
        התראה כשמישהו מתנדב למשמרת שלך או שולח לך הצעה, כשההתנדבות או ההצעה שלך אושרה, ותזכורת בערב
        שלפני משמרת (בשעה {reminderTime()}). בלי מייל. כל ההתראות נשמרות גם בפעמון שבראש המסך.
      </p>

      {state === 'needs-install' && (
        <p className="warning-note small">
          באייפון ההתראות עובדות רק כשהאפליקציה מותקנת במסך הבית (אפשר להתקין למעלה, ב"התקנה כאפליקציה"). אחרי
          ההתקנה פותחים אותה מהאייקון וחוזרים לכאן.
        </p>
      )}
      {state === 'unsupported' && <p className="small">הדפדפן הזה לא תומך בהתראות. ב־Chrome זה עובד.</p>}
      {state === 'blocked' && (
        <p className="warning-note small">
          ההתראות חסומות לאתר הזה בהגדרות הדפדפן. כדי לאפשר: נעילה ליד הכתובת ← הרשאות ← התראות ← לאפשר, ואז לרענן.
        </p>
      )}

      {state === 'off' && (
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            run(enablePush, () => {
              setState('on');
              toast('ההתראות הופעלו במכשיר הזה');
            })
          }
        >
          הפעלת התראות במכשיר הזה
        </button>
      )}

      {state === 'on' && (
        <>
          <p className="success small">ההתראות פועלות במכשיר הזה.</p>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={reminders}
              disabled={busy}
              onChange={(e) => {
                const on = e.target.checked;
                run(
                  () => api.setPushReminders(on),
                  () => toast(on ? `התזכורות הופעלו: בערב שלפני משמרת, בשעה ${reminderTime()}` : 'התזכורות כובו'),
                );
              }}
            />
            <span>תזכורת בערב שלפני משמרת, בשעה {reminderTime()}</span>
          </label>
          <div className="row wrap">
            <button className="small" disabled={busy} onClick={() =>
                run(
                  async () => {
                    await syncPush();
                    await api.sendTestPush();
                  },
                  () => setTestSent(true),
                )
              }
            >
              שליחת התראת בדיקה
            </button>
            <button
              className="small"
              disabled={busy}
              onClick={() =>
                run(disablePush, () => {
                  setState('off');
                  toast('ההתראות כובו במכשיר הזה');
                })
              }
            >
              כיבוי במכשיר הזה
            </button>
          </div>
          {testSent && (
            <div className="push-help small">
              <p>
                <strong>נשלחה התראת בדיקה.</strong> היא אמורה להגיע תוך כמה שניות.
              </p>
              <p className="muted">לא הגיעה? כדאי לבדוק:</p>
              <ul className="muted">
                <li>בהגדרות הטלפון ← אפליקציות ← Chrome (או האפליקציה "משמרות") ← התראות: שהן מופעלות.</li>
                <li>שמצב "נא לא להפריע" או חיסכון בסוללה לא חוסמים התראות.</li>
                <li>
                  אם עדיין לא: ללחוץ "כיבוי במכשיר הזה", ואז שוב "הפעלת התראות במכשיר הזה", ולשלוח בדיקה.
                </li>
              </ul>
            </div>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
