import { useCallback, useEffect, useState } from 'react';
import type { OAuthGrant } from '@supabase/supabase-js';
import { claudeInstallLink, mcpUrl } from '../lib/assistants';
import { supabase, supabaseUrl } from '../lib/supabase';
import { useFeedback } from './Feedback';

const grantedOn = (iso: string) =>
  new Date(iso).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: 'numeric' });

/** The assistants this user approved (OAuth grants), each with a way to take the access back. */
function ConnectedAssistants() {
  const { confirm, toast } = useFeedback();
  const [grants, setGrants] = useState<OAuthGrant[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.auth.oauth.listGrants();
    if (error) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setGrants(data ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
    await load();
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

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast('הכתובת הועתקה');
    } catch {
      toast('לא הצלחתי להעתיק. אפשר לסמן את הכתובת ולהעתיק ידנית.', 'error');
    }
  }

  return (
    <section className="profile-section">
      <h3>חיבור לעוזר AI</h3>
      <p className="muted small">
        אחרי החיבור אפשר לשאול את העוזר, למשל: "מתי המשמרת הבאה שלי?" או "מי מחפש חילוף השבוע?". העוזר רק קורא את
        הלוח ורואה מה שאתה רואה כאן. הוא לא יכול לשנות כלום.
      </p>
      <a className="button primary" href={claudeInstallLink(supabaseUrl)} target="_blank" rel="noopener noreferrer">
        חיבור ל־Claude
      </a>
      <p className="muted small">
        ב־Claude לוחצים "הוסף", ואז מאשרים את הגישה בחלון של האפליקציה שנפתח.
      </p>
      <h4 className="assistant-subtitle">עוזרים מחוברים</h4>
      <ConnectedAssistants />
      <details className="advanced">
        <summary>
          <strong>עוזרים אחרים</strong> (ChatGPT, Gemini)
        </summary>
        <p className="muted small">מוסיפים בהגדרות של העוזר מחבר (Connector) חדש עם הכתובת הזו:</p>
        <div className="row wrap">
          <code className="ltr-inline assistant-url">{address}</code>
          <button className="small" onClick={copy}>
            העתקה
          </button>
        </div>
        <ul className="muted small assistant-steps">
          <li>ChatGPT: בהגדרות, תחת Apps, מפעילים Developer mode ויוצרים מחבר.</li>
          <li>Gemini: בהגדרות, תחת Connected apps, מוסיפים Custom app.</li>
        </ul>
        <p className="muted small">הזמינות שם תלויה במנוי ובמדינה.</p>
      </details>
    </section>
  );
}
