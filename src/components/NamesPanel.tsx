import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { formatDate, israelToday } from '../lib/dates';
import { useAction, useQuery } from '../lib/hooks';
import { likelyDuplicates, mergeClashes, nameStats, type NameStat } from '../lib/names';
import { loadAllShifts } from '../lib/queries';
import { checkName } from '../lib/rosterCheck';
import { SETUP_FILTERS, matchesSetup, setupListText, setupOf, type NameSetup, type SetupFilter } from '../lib/nameSetup';
import { useFeedback } from './Feedback';
import { RosterNameField } from './RosterNameField';
import { SkeletonList } from './Skeleton';

const LIST_ID = 'names-panel-names';
const shiftsLabel = (n: number) => (n === 1 ? 'משמרת אחת' : `${n} משמרות`);

/**
 * Every name on the roster, also of people who have not signed in yet: rename one everywhere, or merge two
 * names of the same person into one. Names that look alike are offered as likely duplicates.
 */
export function NamesPanel() {
  const roster = useQuery(api.rosterNames, []);
  const shifts = useQuery(loadAllShifts, []);
  const details = useQuery(api.adminNameDetails, []);
  const [filter, setFilter] = useState('');
  const [setupFilter, setSetupFilter] = useState<SetupFilter>('all');
  const [editing, setEditing] = useState<{ from: string; to: string } | null>(null);
  const { busy, error, setError, run } = useAction();
  const { confirm, toast } = useFeedback();

  const stats = useMemo(
    () => (roster.data && shifts.data ? nameStats(roster.data, shifts.data, israelToday()) : []),
    [roster.data, shifts.data],
  );
  const names = useMemo(() => stats.map((s) => s.name), [stats]);
  const duplicates = useMemo(() => likelyDuplicates(stats), [stats]);
  const term = filter.trim().toLowerCase();
  // What each name has set up; without the details (before that migration), no marks and no filters.
  const setups = useMemo(() => {
    const map = new Map<string, NameSetup>();
    if (details.data) for (const s of stats) map.set(s.name, setupOf(s.name, s.claimed, details.data));
    return map;
  }, [stats, details.data]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        SETUP_FILTERS.map((f) => [f.id, stats.filter((s) => setups.has(s.name) && matchesSetup(setups.get(s.name)!, f.id)).length]),
      ) as Record<SetupFilter, number>,
    [stats, setups],
  );
  const shown = stats.filter(
    (s) =>
      (!term || s.name.toLowerCase().includes(term)) &&
      (setupFilter === 'all' || !setups.has(s.name) || matchesSetup(setups.get(s.name)!, setupFilter)),
  );
  const filtered = setupFilter !== 'all' && setups.size > 0;

  async function copyShown() {
    try {
      await navigator.clipboard.writeText(setupListText(setupFilter, shown.map((s) => s.name)));
      toast('הרשימה הועתקה');
    } catch {
      toast('לא הצלחנו להעתיק', 'error');
    }
  }
  const loading = (roster.loading && !roster.data) || (shifts.loading && !shifts.data);

  function edit(from: string, to = '') {
    setError(null);
    setFilter('');
    setEditing({ from, to });
    // From a likely duplicate: bring the name's row, where it is edited, into view.
    requestAnimationFrame(() =>
      document.querySelector(`[data-name="${CSS.escape(from)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    );
  }

  async function save() {
    if (!editing) return;
    const from = stats.find((s) => s.name === editing.from);
    const typed = editing.to.trim();
    if (!from || !typed) return;
    const check = checkName(typed, names);
    // A name on the roster, even typed with other spaces or letter case, is a merge into that name.
    const target = check.status === 'known' ? stats.find((s) => s.name === check.name) : undefined;
    const to = target?.name ?? typed;
    if (to === from.name) {
      setEditing(null);
      return;
    }
    const merge = Boolean(target) && to.toLowerCase() !== from.name.toLowerCase();
    if (merge && from.claimed && target!.claimed) {
      setError('לשני השמות יש חשבון באפליקציה, ואי אפשר לאחד שני חשבונות. אפשר לנתק אחד מהם מהשם במשתמשים ומנהלים, ואז לאחד.');
      return;
    }
    const clashes = merge ? mergeClashes(shifts.data ?? [], from.name, to) : [];
    const ok = await confirm({
      title: merge ? `לאחד את "${from.name}" עם "${to}"?` : `לשנות את השם "${from.name}" ל"${to}"?`,
      message: (
        <>
          <p>
            {merge
              ? `"${from.name}" ייעלם מהרשימה, וכל המשמרות שלו (${from.shifts}) יעברו ל"${to}", בלוח הנוכחי ובלוח המקורי, כולל משמרות שעברו.`
              : `השם יתעדכן בכל מקום: ${shiftsLabel(from.shifts)} בלוח הנוכחי ובלוח המקורי, כולל משמרות שעברו.`}{' '}
            גם הצעות חילוף ותשלומים על השם עוברים. בהיסטוריה נשאר השם הישן ברשומות שכבר נכתבו.
          </p>
          {from.claimed && <p>לשם "{from.name}" יש חשבון באפליקציה: גם השם של החשבון ישתנה ל"{to}".</p>}
          {clashes.length > 0 && (
            <p className="warning-note">
              {clashes.length === 1 ? 'בלילה אחד' : `ב־${clashes.length} לילות`} "{to}" יהיה רשום לשתי המשמרות:{' '}
              {clashes.slice(0, 8).map(formatDate).join(', ')}
              {clashes.length > 8 ? '…' : ''}. כדאי לבדוק אותם ביומן אחרי האיחוד.
            </p>
          )}
        </>
      ),
      confirmLabel: merge ? 'איחוד' : 'שינוי השם',
    });
    if (!ok) return;
    run(
      () => api.adminRenameName(from.name, to),
      () => {
        toast(merge ? `אוחד: ${from.name} ← ${to}` : `השם שונה: ${from.name} ← ${to}`);
        setEditing(null);
      },
    );
  }

  function preview(from: NameStat, typed: string): string | null {
    const value = typed.trim();
    if (!value) return null;
    const check = checkName(value, names);
    if (check.status === 'known' && check.name.toLowerCase() !== from.name.toLowerCase()) {
      return `איחוד: כל המשמרות של "${from.name}" (${from.shifts}) יעברו ל"${check.name}", ו"${from.name}" ייעלם מהרשימה.`;
    }
    if (check.status === 'known') return null;
    return `שינוי שם: "${from.name}" יהיה "${value}" בכל מקום.`;
  }

  return (
    <section className="card">
      <h2>שמות ברשימה{stats.length > 0 ? ` (${stats.length})` : ''}</h2>
      <p className="muted small">
        כל השמות שמופיעים בלוח, גם של מי שעוד לא נכנס לאפליקציה. אפשר לשנות שם בכל מקום, או לאחד שני שמות של אותו
        אדם (למשל "משה" ו"משה כהן") לשם אחד.
      </p>
      {(roster.error || shifts.error) && <p className="error">{roster.error ?? shifts.error}</p>}
      {loading && <SkeletonList rows={3} />}
      <datalist id={LIST_ID}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      {duplicates.length > 0 && (
        <div className="names-duplicates">
          <h3>אולי אותו אדם</h3>
          <ul className="user-list">
            {duplicates.map(([a, b]) => (
              <li key={`${a.name}\n${b.name}`}>
                <span className="list-main">
                  <strong>
                    {a.name} ← {b.name}
                  </strong>
                  <span className="small muted">
                    {a.name}: {shiftsLabel(a.shifts)} · {b.name}: {shiftsLabel(b.shifts)}
                  </span>
                </span>
                <button className="small" disabled={busy} onClick={() => edit(a.name, b.name)}>
                  איחוד
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {setups.size > 0 && (
        <div className="setup-filters">
          <div className="filters" role="group" aria-label="סינון לפי מה שחסר">
            {SETUP_FILTERS.map((f) => (
              <button
                key={f.id}
                className={`chip${setupFilter === f.id ? ' selected' : ''}`}
                aria-pressed={setupFilter === f.id}
                onClick={() => setSetupFilter(f.id)}
              >
                {f.label} ({counts[f.id] ?? 0})
              </button>
            ))}
          </div>
          {filtered && shown.length > 0 && (
            <button className="small" onClick={copyShown}>
              העתקת הרשימה
            </button>
          )}
        </div>
      )}
      {stats.length > 8 && (
        <input type="search" placeholder="חיפוש שם" value={filter} onChange={(e) => setFilter(e.target.value)} />
      )}
      <ul className="user-list">
        {shown.map((s) => (
          <li key={s.name} data-name={s.name} className={editing?.from === s.name ? 'names-editing' : undefined}>
            <span className="list-main">
              <strong>
                {s.name}
                {s.claimed && !setups.has(s.name) && <span className="tag">באפליקציה</span>}
              </strong>
              {setups.has(s.name) && <SetupMarks setup={setups.get(s.name)!} />}
              <span className="small muted">
                {s.shifts === 0 ? 'אין משמרות' : shiftsLabel(s.shifts)}
                {s.upcoming > 0 && ` · ${s.upcoming} מהיום והלאה`}
              </span>
              {editing?.from === s.name && (
                <span className="names-edit">
                  <RosterNameField
                    value={editing.to}
                    onChange={(to) => setEditing({ from: s.name, to })}
                    roster={names}
                    listId={LIST_ID}
                    placeholder="שם חדש, או שם מהרשימה לאיחוד"
                    label={`שם חדש ל${s.name}`}
                    expectNew
                    newNote="שם חדש"
                  />
                  {preview(s, editing.to) && <span className="small">{preview(s, editing.to)}</span>}
                  <span className="row">
                    <button className="primary small" disabled={busy || !editing.to.trim()} onClick={save}>
                      שמירה
                    </button>
                    <button className="small" disabled={busy} onClick={() => setEditing(null)}>
                      ביטול
                    </button>
                  </span>
                </span>
              )}
            </span>
            {editing?.from !== s.name && (
              <button className="small" disabled={busy} onClick={() => edit(s.name)}>
                שינוי שם / איחוד
              </button>
            )}
          </li>
        ))}
        {(term || filtered) && shown.length === 0 && <li className="muted small">לא נמצאו שמות.</li>}
      </ul>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** "✓ חשבון · ✓ טלפון · ✗ התראות": what the name has set up, at a glance. */
function SetupMarks({ setup }: { setup: NameSetup }) {
  const marks: [boolean, string][] = [
    [setup.account, 'חשבון'],
    [setup.phone, 'טלפון'],
    [setup.push, 'התראות'],
  ];
  return (
    <span className="setup-marks small">
      {marks.map(([on, label]) => (
        <span key={label} className={on ? 'on' : 'off'}>
          {on ? '✓' : '✗'} {label}
        </span>
      ))}
    </span>
  );
}
