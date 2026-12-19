import { claudeInstallLink, mcpUrl } from '../lib/assistants';
import { supabaseUrl } from '../lib/supabase';
import { useFeedback } from './Feedback';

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
