import { useCallback, useEffect, useState } from 'react';
import type { OAuthGrant } from '@supabase/supabase-js';
import { claudeInstallLink, isClaude } from '../lib/assistants';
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
  const grants = useGrants();
  const claudeConnected = Boolean(grants.grants?.some((g) => isClaude(g.client)));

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
    </section>
  );
}
