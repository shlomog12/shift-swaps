import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { formatDate, israelToday } from '../lib/dates';
import { sameName, useAction, useQuery } from '../lib/hooks';
import { inactiveName, mergeClashes, nameStats, type NameStat } from '../lib/names';
import {
  SETUP_FILTERS,
  localPhone,
  matchesSetup,
  setupListText,
  setupOf,
  type NameSetup,
  type SetupFilter,
} from '../lib/nameSetup';
import { loadAllShifts } from '../lib/queries';
import { checkName } from '../lib/rosterCheck';
import { useFeedback } from './Feedback';
import { RosterNameField } from './RosterNameField';
import { SkeletonList } from './Skeleton';

const LIST_ID = 'names-panel-names';
const shiftsLabel = (n: number) => (n === 1 ? 'משמרת אחת' : `${n} משמרות`);

/** Every roster name with its shifts and setup. */
export function useNameData() {
  const roster = useQuery(api.rosterNames, []);
  const shifts = useQuery(loadAllShifts, []);
  const details = useQuery(api.adminNameDetails, []);
  const namePhones = useQuery(api.adminNamePhones, []);
  const stats = useMemo(
    () => (roster.data && shifts.data ? nameStats(roster.data, shifts.data, israelToday()) : []),
    [roster.data, shifts.data],
  );
  const names = useMemo(() => stats.map((s) => s.name), [stats]);
  return {
    stats,
    names,
    allShifts: shifts.data ?? [],
    details: details.data,
    namePhones: namePhones.data,
    loading: (roster.loading && !roster.data) || (shifts.loading && !shifts.data),
    error: roster.error ?? shifts.error,
  };
}

export type NameData = ReturnType<typeof useNameData>;

/** Renames a roster name everywhere, or merges it into another one, after a confirmation that says what moves. */
function useRename(data: NameData) {
  const { busy, error, setError, run } = useAction();
  const { confirm, toast } = useFeedback();

  async function rename(fromName: string, typedTo: string, onDone?: () => void) {
    const from = data.stats.find((s) => s.name === fromName);
    const typed = typedTo.trim();
    if (!from || !typed) return;
    const check = checkName(typed, data.names);
    // A name on the roster, even typed with other spaces or letter case, is a merge into that name.
    const target = check.status === 'known' ? data.stats.find((s) => s.name === check.name) : undefined;
    const to = target?.name ?? typed;
    if (to === from.name) {
      onDone?.();
      return;
    }
    const merge = Boolean(target) && to.toLowerCase() !== from.name.toLowerCase();
    if (merge && from.claimed && target!.claimed) {
      setError('לשני השמות יש חשבון באפליקציה, ואי אפשר לאחד שני חשבונות. אפשר לנתק אחד מהם מהשם במשתמשים ומנהלים, ואז לאחד.');
      return;
    }
    const clashes = merge ? mergeClashes(data.allShifts, from.name, to) : [];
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
        onDone?.();
      },
    );
  }

  return { busy, error, setError, rename };
}

/**
 * Every name on the roster, also of people who have not signed in yet, with what each has set up: rename one
 * everywhere, or merge it into another name. Names with no shift ahead and no account (people who left) wait in
 * a folded group at the bottom, out of the counts.
 */
export function NamesPanel({ data }: { data: NameData }) {
  const { stats, names, details, namePhones } = data;
  const [filter, setFilter] = useState('');
  const [setupFilter, setSetupFilter] = useState<SetupFilter>('all');
  const [editing, setEditing] = useState<{ from: string; to: string } | null>(null);
  const [phoneEdit, setPhoneEdit] = useState<{ name: string; phone: string } | null>(null);
  const phoneAction = useAction();
  const { busy, error, setError, rename } = useRename(data);
  const { toast } = useFeedback();

  const today = israelToday();
  const active = useMemo(() => stats.filter((s) => !inactiveName(s)), [stats]);
  const inactive = useMemo(() => stats.filter((s) => inactiveName(s)), [stats]);
  // What each name has set up; without the details (before that migration), no marks and no filters.
  const setups = useMemo(() => {
    const map = new Map<string, NameSetup>();
    if (details) for (const s of stats) map.set(s.name, setupOf(s.name, s.claimed, details, namePhones ?? []));
    return map;
  }, [stats, details, namePhones]);
  const addedPhone = (name: string) => namePhones?.find((p) => sameName(p.name, name))?.phone ?? null;
  // The account's own phone, set by its owner: then there is nothing for an admin to add.
  const ownPhone = (name: string) => Boolean(details?.find((d) => sameName(d.name, name))?.has_phone);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        SETUP_FILTERS.map((f) => [
          f.id,
          active.filter((s) => setups.has(s.name) && matchesSetup(setups.get(s.name)!, f.id)).length,
        ]),
      ) as Record<SetupFilter, number>,
    [active, setups],
  );
  const term = filter.trim().toLowerCase();
  const byTerm = (s: NameStat) => !term || s.name.toLowerCase().includes(term);
  const shown = active.filter(
    (s) => byTerm(s) && (setupFilter === 'all' || !setups.has(s.name) || matchesSetup(setups.get(s.name)!, setupFilter)),
  );
  const shownInactive = setupFilter === 'all' ? inactive.filter(byTerm) : [];
  const filtered = setupFilter !== 'all' && setups.size > 0;

  function edit(from: string) {
    setError(null);
    setPhoneEdit(null);
    setEditing({ from, to: '' });
  }

  function editPhone(name: string) {
    phoneAction.setError(null);
    setEditing(null);
    const current = addedPhone(name);
    setPhoneEdit({ name, phone: current ? localPhone(current) : '' });
  }

  function savePhone(phone: string) {
    if (!phoneEdit) return;
    const { name } = phoneEdit;
    phoneAction.run(
      () => api.adminSetNamePhone(name, phone),
      () => {
        toast(phone.trim() ? `הטלפון של ${name} נשמר` : `הטלפון של ${name} הוסר`);
        setPhoneEdit(null);
      },
    );
  }

  async function copyShown() {
    try {
      await navigator.clipboard.writeText(setupListText(setupFilter, shown.map((s) => s.name)));
      toast('הרשימה הועתקה');
    } catch {
      toast('לא הצלחנו להעתיק', 'error');
    }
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

  const row = (s: NameStat) => (
    <li
      key={s.name}
      data-name={s.name}
      className={editing?.from === s.name || phoneEdit?.name === s.name ? 'names-editing' : undefined}
    >
      <span className="list-main">
        <strong>
          {s.name}
          {s.claimed && !setups.has(s.name) && <span className="tag">באפליקציה</span>}
        </strong>
        {setups.has(s.name) && <SetupMarks setup={setups.get(s.name)!} />}
        <span className="small muted">
          {s.shifts === 0 ? 'אין משמרות' : shiftsLabel(s.shifts)}
          {s.upcoming > 0 && ` · ${s.upcoming} מהיום והלאה`}
          {s.upcoming === 0 && s.lastNight && s.lastNight < today && ` · האחרונה ב־${formatDate(s.lastNight)}`}
        </span>
        {addedPhone(s.name) && !ownPhone(s.name) && phoneEdit?.name !== s.name && (
          <span className="small muted">
            טלפון: <bdi>{localPhone(addedPhone(s.name)!)}</bdi>
          </span>
        )}
        {phoneEdit?.name === s.name && (
          <span className="names-edit">
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              dir="ltr"
              placeholder="050-1234567"
              aria-label={`טלפון של ${s.name}`}
              value={phoneEdit.phone}
              onChange={(e) => setPhoneEdit({ name: s.name, phone: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && phoneEdit.phone.trim() && savePhone(phoneEdit.phone)}
              autoFocus
            />
            <span className="small muted">
              {s.claimed
                ? 'ישמש להודעות וואטסאפ עד שבעל החשבון יוסיף טלפון בעצמו.'
                : 'ישמש להודעות וואטסאפ אליו, גם לפני שהתחבר לאפליקציה.'}
            </span>
            {phoneAction.error && <span className="error small">{phoneAction.error}</span>}
            <span className="row">
              <button
                className="primary small"
                disabled={phoneAction.busy || !phoneEdit.phone.trim()}
                onClick={() => savePhone(phoneEdit.phone)}
              >
                שמירה
              </button>
              {addedPhone(s.name) && (
                <button className="small danger" disabled={phoneAction.busy} onClick={() => savePhone('')}>
                  הסרה
                </button>
              )}
              <button className="small" disabled={phoneAction.busy} onClick={() => setPhoneEdit(null)}>
                ביטול
              </button>
            </span>
          </span>
        )}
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
              <button
                className="primary small"
                disabled={busy || !editing.to.trim()}
                onClick={() => rename(editing.from, editing.to, () => setEditing(null))}
              >
                שמירה
              </button>
              <button className="small" disabled={busy} onClick={() => setEditing(null)}>
                ביטול
              </button>
            </span>
          </span>
        )}
      </span>
      {editing?.from !== s.name && phoneEdit?.name !== s.name && (
        <span className="names-actions">
          {namePhones !== null && namePhones !== undefined && !ownPhone(s.name) && (
            <button className="small" disabled={busy || phoneAction.busy} onClick={() => editPhone(s.name)}>
              {addedPhone(s.name) ? 'עריכת טלפון' : 'הוספת טלפון'}
            </button>
          )}
          <button className="small" disabled={busy} onClick={() => edit(s.name)}>
            שינוי שם / איחוד
          </button>
        </span>
      )}
    </li>
  );

  return (
    <section className="card">
      <h2>שמות ברשימה{active.length > 0 ? ` (${active.length})` : ''}</h2>
      <p className="muted small">
        כל השמות בלוח, גם של מי שעוד לא נכנס לאפליקציה. אפשר להוסיף טלפון לשם, לשנות שם בכל מקום, או לאחד אותו עם שם אחר.
      </p>
      {data.error && <p className="error">{data.error}</p>}
      {data.loading && <SkeletonList rows={3} />}
      <datalist id={LIST_ID}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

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
        {shown.map(row)}
        {(term || filtered) && shown.length === 0 && shownInactive.length === 0 && (
          <li className="muted small">לא נמצאו שמות.</li>
        )}
      </ul>
      {shownInactive.length > 0 && (
        <details className="names-inactive" open={Boolean(term) || undefined}>
          <summary>בלי משמרות קרובות ובלי חשבון ({shownInactive.length})</summary>
          <p className="muted small">
            כנראה מי שעזבו. הם נשארים כאן בגלל משמרות שעברו, ויחזרו לרשימה לבד אם ישובצו שוב.
          </p>
          <ul className="user-list">{shownInactive.map(row)}</ul>
        </details>
      )}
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
