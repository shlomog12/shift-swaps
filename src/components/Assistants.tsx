import { useCallback, useEffect, useState } from 'react';
import type { OAuthGrant } from '@supabase/supabase-js';
import { CHATGPT_SETTINGS, GEMINI_HOME, claudeInstallLink, isClaude, mcpUrl } from '../lib/assistants';
import { supabase, supabaseUrl } from '../lib/supabase';
import { useFeedback } from './Feedback';

const grantedOn = (iso: string) =>
  new Date(iso).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: 'numeric' });

type Grants = { grants: OAuthGrant[] | null; failed: boolean; reload: () => Promise<void> };

/** The assistants this user approved (OAuth grants). */
function useGrants(): Grants {
  const [grants, setGrants] = useState<OAuthGrant[] | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    const { data, error } = await supabase.auth.oauth.listGrants();
    if (error) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setGrants(data ?? []);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { grants, failed, reload };
}

/** The approved assistants, each with a way to take the access back. */
function ConnectedAssistants({ grants, failed, reload }: Grants) {
  const { confirm, toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);

  async function revoke(grant: OAuthGrant) {
    const name = grant.client.name || 'העוזר';
    const ok = await confirm({
      title: `לנתק את ${name}?`,
      message: 'הגישה ללוח תיחסם מיד. כדי לחבר שוב צריך להוסיף את המחבר מחדש ולאשר.',
      confirmLabel: 'לנתק',
      danger: true,
    });
    if (!ok) return;
    setBusy(grant.client.id);
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId: grant.client.id });
    setBusy(null);
    if (error) {
      toast(`הניתוק נכשל: ${error.message}`, 'error');
      return;
    }
    toast(`${name} נותק`);
    await reload();
  }

  if (failed) return <p className="muted small">לא הצלחתי לטעון את רשימת העוזרים המחוברים.</p>;
  if (!grants) return <p className="muted small">טוען…</p>;
  if (!grants.length) return <p className="muted small">אין עוזרים מחוברים.</p>;
  return (
    <ul className="assistant-grants">
      {grants.map((g) => (
        <li key={g.client.id}>
          <div>
            <strong>{g.client.name || 'עוזר ללא שם'}</strong>
            <div className="muted small">אושר ב־{grantedOn(g.granted_at)}</div>
          </div>
          <button className="small danger" disabled={busy === g.client.id} onClick={() => revoke(g)}>
            ניתוק
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Connecting an AI assistant to the roster: read-only, through the MCP server. */
export function AssistantsSection() {
  const { toast } = useFeedback();
  const address = mcpUrl(supabaseUrl);
  const grants = useGrants();
  const claudeConnected = Boolean(grants.grants?.some((g) => isClaude(g.client)));

  // Not awaited before the link opens: the new tab must open within the tap, or the browser may block it.
  function copy(done = 'הכתובת הועתקה') {
    navigator.clipboard.writeText(address).then(
      () => toast(done),
      () => toast('לא הצלחתי להעתיק. אפשר לסמן את הכתובת ולהעתיק ידנית.', 'error'),
    );
  }

  return (
    <section className="profile-section">
      <h3>חיבור לעוזר AI</h3>
      <p className="muted small">
        אחרי החיבור אפשר לשאול את העוזר, למשל: "מתי המשמרת הבאה שלי?" או "מי מחפש חילוף השבוע?". העוזר רק קורא את
        הלוח ורואה מה שאתה רואה כאן. הוא לא יכול לשנות כלום.
      </p>
      {claudeConnected ? (
        <p className="success small">✓ Claude מחובר. אפשר לשאול אותו על הלוח בכל שיחה.</p>
      ) : (
        <>
          <a className="button primary" href={claudeInstallLink(supabaseUrl)} target="_blank" rel="noopener noreferrer">
            חיבור ל־Claude
          </a>
          <p className="muted small">ב־Claude לוחצים "הוסף", ואז מאשרים את הגישה בחלון של האפליקציה שנפתח.</p>
        </>
      )}
      <h4 className="assistant-subtitle">עוזרים מחוברים</h4>
      <ConnectedAssistants {...grants} />
      <details className="advanced">
        <summary>
          <strong>עוזרים אחרים</strong> (ChatGPT, Gemini)
        </summary>
        <p className="muted small">
          שם אין קישור שממלא את הפרטים לבד: מעתיקים את הכתובת, פותחים את ההגדרות ומוסיפים מחבר חדש.
        </p>
        <div className="row wrap">
          <code className="ltr-inline assistant-url">{address}</code>
          <button className="small" onClick={() => copy()}>
            העתקת הכתובת
          </button>
        </div>
        <div className="assistant-other">
          <a
            className="button"
            href={CHATGPT_SETTINGS}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => copy('הכתובת הועתקה. ב־ChatGPT מדביקים אותה במחבר החדש.')}
          >
            העתקה ופתיחת ChatGPT
          </a>
          <p className="muted small">
            הכתובת מועתקת וההגדרות נפתחות. ב־Advanced settings מפעילים Developer mode, לוחצים Create, מדביקים את הכתובת
            ומאשרים את הגישה באפליקציה. זמין רק בחלק מהמנויים.
          </p>
        </div>
        <div className="assistant-other">
          <a
            className="button"
            href={GEMINI_HOME}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => copy('הכתובת הועתקה. ב־Gemini מדביקים אותה ב־Add a custom app.')}
          >
            העתקה ופתיחת Gemini
          </a>
          <p className="muted small">
            הכתובת מועתקת ו־Gemini נפתח. בהגדרות (Settings) נכנסים ל־Connected apps (לפעמים תחת Personal
            Intelligence), ותחת Custom apps לוחצים Add a custom app, מדביקים ולוחצים Next. את זה אפשר לעשות רק באתר,
            לא באפליקציה, ולכן הכי נוח מהמחשב. אחר כך זה עובד גם בטלפון. כרגע זמין רק בחלק מהמדינות והחשבונות.
          </p>
        </div>
      </details>
    </section>
  );
}
