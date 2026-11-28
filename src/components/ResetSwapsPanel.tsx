import { useState } from 'react';
import { api } from '../lib/api';
import { SLOT_HOURS, formatDate, formatDateRange, israelToday } from '../lib/dates';
import { downloadText, rosterCsv } from '../lib/exportCsv';
import { useAction } from '../lib/hooks';
import { loadShifts } from '../lib/queries';
import { resetToPlan, type ResetChange } from '../lib/resetSwaps';
import type { ImportRow } from '../lib/importSheet';
import type { Shift } from '../lib/types';
import { DateField } from './DateField';
import { useFeedback } from './Feedback';

const CHUNK = 1000;
const SHOWN = 100;

/**
 * Puts the actual roster back to the original one in a date range: every swap and take on shifts that have
 * not started is undone. Shows what changes first, downloads the actual roster as a backup, and asks for a
 * typed confirmation.
 */
export function ResetSwapsPanel() {
  const [from, setFrom] = useState(israelToday());
  const [to, setTo] = useState('');
  const [preview, setPreview] = useState<{ shifts: Shift[]; changes: ResetChange[]; rows: ImportRow[] } | null>(null);
  const [all, setAll] = useState(false);
  const { busy, error, setError, run } = useAction();
  const { confirm, toast } = useFeedback();

  function changeRange(set: (v: string) => void) {
    return (v: string) => {
      set(v);
      setPreview(null);
    };
  }

  async function check() {
    setError(null);
    if (to && to < from) {
      setError('טווח התאריכים לא תקין.');
      return;
    }
    run(async () => {
      const shifts = await loadShifts(from, to || '9999-12-31');
      if (shifts.length > 0 && !shifts.some((s) => 'planned_assignee' in s)) {
        throw new Error('אין עדיין לוח מקורי (צריך את המיגרציה של הלוח המקורי).');
      }
      setAll(false);
      setPreview({ shifts, ...resetToPlan(shifts) });
    });
  }

  async function reset() {
    if (!preview || preview.rows.length === 0) return;
    const n = preview.changes.length;
    const ok = await confirm({
      title: n === 1 ? 'להחזיר משמרת אחת ללוח המקורי?' : `להחזיר ${n} משמרות ללוח המקורי?`,
      message: (
        <>
          <p>
            <strong>כל החילופים והלקיחות במשמרות האלה יתבטלו</strong>, וישובץ בהן מי שבלוח המקורי. בקשות חילוף
            פתוחות עליהן יבוטלו. משמרות שכבר התחילו לא משתנות.
          </p>
          <p>לפני כן יירד קובץ גיבוי של השיבוץ בפועל. כדי לבטל אחר כך: לייבא אותו בייבוא/ייצוא.</p>
          <p>לאישור יש להקליד "איפוס".</p>
        </>
      ),
      confirmLabel: 'איפוס החילופים',
      danger: true,
      requireText: 'איפוס',
    });
    if (!ok) return;
    const last = preview.shifts[preview.shifts.length - 1]?.night ?? from;
    downloadText(rosterCsv(preview.shifts), `shifts_${from}_${last}_before_reset.csv`);
    run(
      async () => {
        for (let i = 0; i < preview.rows.length; i += CHUNK) await api.adminImport(preview.rows.slice(i, i + CHUNK));
      },
      () => {
        toast(n === 1 ? 'משמרת אחת הוחזרה ללוח המקורי' : `${n} משמרות הוחזרו ללוח המקורי`);
        setPreview(null);
      },
    );
  }

  const shown = preview && !all ? preview.changes.slice(0, SHOWN) : preview?.changes;

  return (
    <section className="card">
      <h2>איפוס החילופים</h2>
      <p className="muted small">
        מחזיר את השיבוץ בפועל ללוח המקורי בטווח שנבחר: כל חילוף ולקיחה במשמרות שעוד לא התחילו מתבטלים. קודם מוצג
        מה ישתנה, ושום דבר לא נשמר לפני האישור.
      </p>
      <div className="row wrap">
        <DateField label="מתאריך" value={from} onChange={changeRange(setFrom)} />
        <DateField label="עד תאריך (ריק = עד הסוף)" value={to} onChange={changeRange(setTo)} />
      </div>
      <div className="row">
        <button className="primary" disabled={busy || !from} onClick={check}>
          מה ישתנה? (תצוגה מקדימה)
        </button>
      </div>
      {error && <p className="error">{error}</p>}

      {preview && preview.changes.length === 0 && (
        <p className="success">אין חילופים בטווח הזה: השיבוץ בפועל כבר זהה ללוח המקורי.</p>
      )}
      {preview && preview.changes.length > 0 && (
        <>
          <p className="small">
            <strong>
              {preview.changes.length === 1 ? 'משמרת אחת תחזור' : `${preview.changes.length} משמרות יחזרו`}
            </strong>{' '}
            ללוח המקורי
            {` (${rangeText(preview.changes[0].night, preview.changes[preview.changes.length - 1].night)})`}
            .
          </p>
          <div className="table-wrap">
            <table className="preview">
              <thead>
                <tr>
                  <th>משמרת</th>
                  <th>עכשיו</th>
                  <th>יחזור ל</th>
                </tr>
              </thead>
              <tbody>
                {shown!.map((c) => (
                  <tr key={`${c.night}/${c.slot}`}>
                    <td>
                      {formatDate(c.night)}
                      <div className="muted small">{SLOT_HOURS[c.slot]}</div>
                    </td>
                    <td>{c.actual ?? <span className="muted">פנוי</span>}</td>
                    <td className="cell-changed">{c.planned ?? <span className="muted">פנוי</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!all && preview.changes.length > SHOWN && (
            <button className="link small" onClick={() => setAll(true)}>
              הצגת כל {preview.changes.length} המשמרות
            </button>
          )}
          <div className="row">
            <button className="danger" disabled={busy} onClick={reset}>
              איפוס החילופים
            </button>
            <button disabled={busy} onClick={() => setPreview(null)}>
              ביטול
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function rangeText(first: string, last: string): string {
  return first === last ? formatDate(first) : formatDateRange(first, last, true);
}
