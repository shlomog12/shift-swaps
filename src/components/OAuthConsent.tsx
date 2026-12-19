import { useEffect, useState } from 'react';
import { clearPendingAuthorization, destination } from '../lib/oauthConsent';
import { supabase } from '../lib/supabase';
import type { Profile } from '../lib/types';

type Details = { clientName: string; redirectUri: string; email: string };

/**
 * An assistant (Claude, ChatGPT…) asks to read the roster as this user, through the MCP server
 * (supabase/functions/mcp). Approving sends the browser back to the assistant, signed in; it can then read
 * what the user can read in the app, and change nothing.
 */
export function OAuthConsent({ authorizationId, profile, onDone }: { authorizationId: string; profile: Profile; onDone: () => void }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error: e }) => {
      if (cancelled) return;
      if (e || !data) {
        setError(e?.message ?? 'הבקשה לא נמצאה.');
        return;
      }
      // Approved before: straight back to the assistant.
      if (!('authorization_id' in data)) {
        clearPendingAuthorization();
        window.location.href = data.redirect_url;
        return;
      }
      setDetails({ clientName: data.client.name || 'עוזר AI', redirectUri: data.redirect_uri, email: data.user.email });
    });
    return () => {
      cancelled = true;
    };
  }, [authorizationId]);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const call = approve ? supabase.auth.oauth.approveAuthorization : supabase.auth.oauth.denyAuthorization;
    const { data, error: e } = await call.call(supabase.auth.oauth, authorizationId, { skipBrowserRedirect: true });
    if (e || !data) {
      setBusy(false);
      setError(e?.message ?? 'משהו השתבש. אפשר לנסות שוב מהעוזר.');
      return;
    }
    clearPendingAuthorization();
    window.location.href = data.redirect_url;
  }

  function dismiss() {
    clearPendingAuthorization();
    onDone();
  }

  const target = details ? destination(details.redirectUri) : null;

  return (
    <div className="center-page">
      <div className="card oauth-consent">
        <img src="./icon.svg" alt="" width={56} height={56} />
        {!details && !error && <p className="muted">טוען את הבקשה…</p>}
        {error && (
          <>
            <h1>אי אפשר להשלים את החיבור</h1>
            <p className="error">{error}</p>
            <p className="muted small">אפשר להתחיל את החיבור מחדש מתוך העוזר.</p>
            <button onClick={dismiss}>לאפליקציה</button>
          </>
        )}
        {details && (
          <>
            <h1>לאשר ל{details.clientName} גישה ללוח?</h1>
            {target && (
              <div className={`oauth-destination${target.kind === 'unknown' ? ' warning-note' : ''}`}>
                <div>
                  הגישה תעבור אל:{' '}
                  <strong dir="ltr" className="oauth-host">
                    {target.host}
                  </strong>
                </div>
                {target.kind === 'known' && <div className="small">זו הכתובת של {target.name}.</div>}
                {target.kind === 'local' && (
                  <div className="small">תוכנה במחשב הזה (למשל Claude Code). אשר רק אם הפעלת אותה עכשיו בעצמך.</div>
                )}
                {target.kind === 'unknown' && (
                  <div className="small">
                    <strong>כתובת לא מוכרת.</strong> את השם "{details.clientName}" בחר מי שביקש את הגישה, והוא לא מוכיח
                    כלום. אשר רק אם אתה יודע בדיוק מה הכתובת הזו.
                  </div>
                )}
              </div>
            )}
            <p>
              <strong>{details.clientName}</strong> יוכל לקרוא את לוח המשמרות בשמך, {profile.display_name ?? details.email}:
            </p>
            <ul className="oauth-scopes">
              <li>המשמרות שלך ושל כל השאר, ומי מחפש חילוף</li>
              <li>משמרות פנויות, ואיך כתוב כל שם ברשימה</li>
            </ul>
            <p className="small">
              <strong>הוא לא יוכל לשנות כלום</strong>: לא לקחת משמרות, לא לבקש חילוף ולא לאשר. הוא רואה רק מה שאתה רואה
              באפליקציה.
            </p>
            <div className="row">
              <button className="primary" disabled={busy} onClick={() => decide(true)}>
                אישור
              </button>
              <button disabled={busy} onClick={() => decide(false)}>
                דחייה
              </button>
            </div>
            <p className="muted small">אם לא ביקשת לחבר עוזר AI לאפליקציה, כדאי לדחות.</p>
          </>
        )}
      </div>
    </div>
  );
}
