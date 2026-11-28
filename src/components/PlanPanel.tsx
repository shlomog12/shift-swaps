import { useState } from 'react';
import { api } from '../lib/api';
import { formatDate, israelToday, SLOT_HOURS } from '../lib/dates';
import { useAction } from '../lib/hooks';
import { reconstructPlan, type PlanRow } from '../lib/plan';
import { loadAllAudit, loadAllShifts } from '../lib/queries';
import { useFeedback } from './Feedback';
import { SkeletonList } from './Skeleton';

interface Change extends PlanRow {
  before: string | null;
  actual: string | null;
}

const SHOWN = 150;
const MIGRATION_MISSING = 'missing';
const CHUNK = 1500;
const SWAPPED_SHOWN = 5;

/**
 * The original roster: what the admin planned, before swaps. Rebuilds it from the history, shows what would
 * change, and saves it only after the admin confirms.
 */
export function PlanPanel() {
  const [changes, setChanges] = useState<Change[] | null>(null);
  // Shifts someone else does now than the original says (swaps and takes): expected, and not "to fix".
  const [swapped, setSwapped] = useState<Change[]>([]);
  const [loading, setLoading] = useState(false);
  const [all, setAll] = useState(false);
  const { busy, error, setError, run } = useAction();
  const { confirm, toast } = useFeedback();

  async function analyze() {
    setError(null);
    setLoading(true);
    setChanges(null);
    try {
      const [shifts, history] = await Promise.all([loadAllShifts(), loadAllAudit()]);
      if (shifts.length > 0 && !shifts.some((s) => 'planned_assignee' in s)) {
        setError(MIGRATION_MISSING);
        return;
      }
      const byKey = new Map(shifts.map((s) => [`${s.night}/${s.slot}`, s]));
      const today = israelToday();
      setSwapped(
        shifts
          .filter((s) => s.night >= today && (s.planned_assignee ?? '').toLowerCase() !== (s.assignee ?? '').toLowerCase())
          .map((s) => ({ night: s.night, slot: s.slot, name: s.planned_assignee ?? null, before: null, actual: s.assignee })),
      );
      const rebuilt = reconstructPlan(shifts, history);
      setChanges(
        rebuilt
          .map((r) => {
            const s = byKey.get(`${r.night}/${r.slot}`)!;
            return { ...r, before: s.planned_assignee ?? null, actual: s.assignee };
          })
          .filter((c) => c.name !== c.before),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!changes || changes.length === 0) return;
    const ok = await confirm({
      title: changes.length === 1 ? 'להחליף את הלוח המקורי במשמרת אחת?' : `להחליף את הלוח המקורי ב־${changes.length} משמרות?`,
      message: (
        <>
          <p>
            <strong>
              מהלוח המקורי יימחקו כל החילופים, לקיחות המשמרות והצעות ההחלפה שנעשו מאז הייבוא של כל לילה.
            </strong>{' '}
            במקומם ייכתב מה שמוצג בטבלה.
          </p>
          <p>
            שינויים של מנהל שנשמרו "גם בלוח המקורי" נשארים. השיבוץ בפועל (מי עושה כל משמרת עכשיו) לא משתנה. אי אפשר
            לבטל את הפעולה.
          </p>
          <p>לאישור יש להקליד "שחזור".</p>
        </>
      ),
      confirmLabel: 'החלפת הלוח המקורי',
      danger: true,
      requireText: 'שחזור',
    });
    if (!ok) return;
    const rows = changes.map(({ night, slot, name }) => ({ night, slot, name }));
    run(
      async () => {
        for (let i = 0; i < rows.length; i += CHUNK) await api.adminSetPlan(rows.slice(i, i + CHUNK));
      },
      () => {
        toast('הלוח המקורי עודכן');
        setChanges([]);
      },
    );
  }

  const shown = changes && !all ? changes.slice(0, SHOWN) : changes;

  return (
    <section className="card">
      <h2>בדיקה ותיקון של הלוח המקורי</h2>
      <p className="muted small">
        הלוח המקורי הוא מה שנקבע בייבוא, בבניית הלוח או בעריכה שסומנה "גם בלוח המקורי". חילופים ולקיחות לא משנים
        אותו, ולכן הוא הבסיס ללוח הבא. הכלי הזה בודק שהלוח המקורי נשמר נכון: הוא בונה אותו מחדש מההיסטוריה (מבטל
        אחורה כל חילוף ולקיחה) ומשווה. ברוב המקרים אין מה לתקן.
      </p>
      <button className="primary" disabled={loading || busy} onClick={analyze}>
        שחזור מההיסטוריה (תצוגה מקדימה)
      </button>
      {loading && <SkeletonList rows={3} />}
      {error === MIGRATION_MISSING ? (
        <p className="error">
          צריך להריץ קודם ב־SQL Editor את הקובץ <span className="ltr-inline">20261206000000_planned_roster.sql</span>.
        </p>
      ) : (
        error && <p className="error">{error}</p>
      )}

      {changes && changes.length === 0 && (
        <>
          <p className="success">הלוח המקורי שמור נכון, ואין בו מה לתקן.</p>
          {swapped.length > 0 && (
            <div className="small">
              <p>
                זה לא אומר שאין חילופים: חילופים ולקיחות משנים רק את השיבוץ בפועל, והלוח המקורי נשאר כמו שהיה.{' '}
                {swapped.length === 1 ? 'משמרת אחת מהיום והלאה' : `${swapped.length} משמרות מהיום והלאה`} נעשות עכשיו
                על ידי מישהו אחר מהלוח המקורי
                {swapped.length > SWAPPED_SHOWN ? `, למשל:` : ':'}
              </p>
              <ul className="plain-list">
                {swapped.slice(0, SWAPPED_SHOWN).map((c) => (
                  <li key={`${c.night}/${c.slot}`}>
                    {formatDate(c.night)} {SLOT_HOURS[c.slot]}: במקור {c.name ?? 'פנוי'}, בפועל {c.actual ?? 'פנוי'}
                  </li>
                ))}
              </ul>
              <p className="muted">את כולן אפשר לראות ביומן: ⋯ ← הלוח המקורי.</p>
            </div>
          )}
        </>
      )}
      {changes && changes.length > 0 && (
        <>
          <p className="small">
            <strong>{changes.length === 1 ? 'משמרת אחת תתעדכן' : `${changes.length} משמרות יתעדכנו`}</strong> בלוח המקורי: יימחקו ממנו כל החילופים ולקיחות המשמרות מאז
            הייבוא. שינויים של מנהל שנשמרו "גם בלוח המקורי" נשארים. שום דבר לא נשמר לפני האישור.
          </p>
          <div className="table-wrap">
            <table className="preview">
              <thead>
                <tr>
                  <th>משמרת</th>
                  <th>מקורי (משוחזר)</th>
                  <th>בפועל</th>
                </tr>
              </thead>
              <tbody>
                {shown!.map((c) => (
                  <tr key={`${c.night}/${c.slot}`}>
                    <td>
                      {formatDate(c.night)}
                      <div className="muted small">{SLOT_HOURS[c.slot]}</div>
                    </td>
                    <td className="cell-changed">
                      {c.name ?? <span className="muted">פנוי</span>}
                      <div className="muted small">היה רשום: {c.before ?? 'פנוי'}</div>
                    </td>
                    <td>{c.actual ?? <span className="muted">פנוי</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!all && changes.length > SHOWN && (
            <button className="link small" onClick={() => setAll(true)}>
              הצגת כל {changes.length} השינויים
            </button>
          )}
          <div className="row">
            <button className="primary" disabled={busy} onClick={save}>
              שמירה בלוח המקורי
            </button>
            <button disabled={busy} onClick={() => setChanges(null)}>
              ביטול
            </button>
          </div>
        </>
      )}
    </section>
  );
}
