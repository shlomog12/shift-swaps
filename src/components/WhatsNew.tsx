import { useState } from 'react';
import { useMe } from '../lib/hooks';

const SEEN_KEY = 'news-roster-edit-seen';

/** Marks the roster-edit announcement as read in this browser. */
export function markNewsSeen() {
  localStorage.setItem(SEEN_KEY, 'yes');
}

/** Announces the roster edit mode above the calendar, until tried or dismissed (once per browser). */
export function WhatsNew({ onTry }: { onTry: () => void }) {
  const me = useMe();
  const [show, setShow] = useState(() => localStorage.getItem(SEEN_KEY) !== 'yes');
  // An admin looking through someone else's eyes is not the one to tell.
  if (!show || me.actingFor) return null;

  return (
    <section className="card whats-new" aria-labelledby="whats-new-title">
      <h2 id="whats-new-title">חדש: עדכון חילוף שכבר סגרתם</h2>
      <p>
        סגרתם חילוף ביניכם, גם משולש? לוחצים על <strong>עריכת הסידור</strong>, מסמנים מי שומר בכל משמרת ושומרים. אף אחד
        לא צריך לאשר, ובסוף מחכה הודעת וואטסאפ מוכנה לכל מי שהמשמרות שלו השתנו.
      </p>
      <p className="muted small">עוד מחפשים מחליף? מפרסמים בקשת חילוף, כרגיל.</p>
      <div className="row">
        <button className="primary small" onClick={onTry}>
          לעריכת הסידור
        </button>
        <button
          className="small"
          onClick={() => {
            markNewsSeen();
            setShow(false);
          }}
        >
          הבנתי
        </button>
      </div>
    </section>
  );
}
