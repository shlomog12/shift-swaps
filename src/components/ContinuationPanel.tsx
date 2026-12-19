import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import {
  DEFAULT_MONTHS,
  ROTATION_LOOKBACK,
  addMonths,
  defaultContinuationRange,
  generateContinuation,
  generateRotation,
  nightsForCycles,
  rotationLine,
  rotationQueue,
  type ContinuationMode,
  type PeopleChange,
} from '../lib/continuation';
import { SLOT_HOURS, addDays, daysBetween, formatDate, formatDateRange, formatLongDate, israelToday, nightLabel } from '../lib/dates';
import { useAction, useQuery } from '../lib/hooks';
import type { ImportRow } from '../lib/importSheet';
import { loadAllShifts, loadShifts } from '../lib/queries';
import type { Shift } from '../lib/types';
import { useFeedback } from './Feedback';
import { rowState } from './ImportPreview';
import { DateField } from './DateField';
import { RosterNameField } from './RosterNameField';
import { SkeletonList } from './Skeleton';
import { checkName } from '../lib/rosterCheck';

const IMPORT_CHUNK = 1000;
type SlotKey = 'slot1' | 'slot2';

const planned = (s: Shift) => ('planned_assignee' in s ? (s.planned_assignee ?? null) : s.assignee);
const cellKey = (night: string, slot: SlotKey) => `${night}/${slot}`;

function counts(names: (string | null)[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const n of names) if (n) out.set(n, (out.get(n) ?? 0) + 1);
  return out;
}

interface Draft {
  rows: ImportRow[];
  existing: Map<string, Shift>;
  /** Cells emptied because their person left: which name was there. */
  left: Map<string, string>;
}

type Show = 'all' | 'attention' | 'changed';
type LengthBy = 'cycles' | 'months';

/** Everything the admin set up and edited, kept in this browser until the roster is created or discarded. */
interface Saved {
  savedAt: string;
  start: string;
  months: number;
  /** A rotation's length: whole rounds, or months. Missing in older drafts: months. */
  lengthBy?: LengthBy;
  cycles?: number;
  /** Missing in drafts saved before the rotation existed: those were copies. */
  mode?: ContinuationMode;
  /** First night of a source chosen by hand; empty: the nights right before the start. */
  customFrom: string;
  swapSlots: boolean;
  changes: PeopleChange[];
  joiners: string[];
  draft: { rows: ImportRow[]; left: [string, string][] } | null;
}

const SAVED_KEY = 'continuation-draft-v2';
const MONTH_CHOICES = [1, 2, 3];
const CYCLE_CHOICES = [1, 2, 3, 4, 5, 6];
const DEFAULT_CYCLES = 3;

function readSaved(): Saved | null {
  localStorage.removeItem('continuation-draft'); // the earlier format (source dates instead of months)
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as Saved | null;
    return saved && Array.isArray(saved.changes) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Builds the next roster from the original one: same order, continuing straight on (whatever the weekday),
 * optionally with the first and second shifts swapped, with people replaced or leaving. Nothing is assigned automatically: the preview is an
 * editable table where the admin fills a leaver's shifts and sets a newcomer's.
 */
export function ContinuationPanel() {
  const all = useQuery(loadAllShifts, []);
  const names = useQuery(api.rosterNames, []);

  // Work in progress survives switching tabs, reloading and a dropped connection.
  const [restored] = useState(readSaved);
  // The admin chooses the new roster (start and months); the source is the same number of nights right before
  // it, unless another one is chosen under "advanced".
  const [start, setStart] = useState(restored?.start ?? '');
  const [months, setMonths] = useState(restored?.months ?? DEFAULT_MONTHS);
  const [customFrom, setCustomFrom] = useState(restored?.customFrom ?? '');
  const [mode, setMode] = useState<ContinuationMode>(restored ? (restored.mode ?? 'copy') : 'rotation');
  const rotation = mode === 'rotation';
  const [lengthBy, setLengthBy] = useState<LengthBy>(restored ? (restored.lengthBy ?? 'months') : 'cycles');
  const [cycles, setCycles] = useState(restored?.cycles ?? DEFAULT_CYCLES);
  const byCycles = rotation && lengthBy === 'cycles';
  // On by default: the hours change every round. In a rotation, each person gets the other shift of the night
  // than last time; in a copy, the first and second shifts are swapped.
  const [swapSlots, setSwapSlots] = useState(restored?.swapSlots ?? true);
  const [changes, setChanges] = useState<PeopleChange[]>(restored?.changes ?? []);
  const [joiners, setJoiners] = useState<string[]>(restored?.joiners ?? []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  // Until a saved table is back, saving would overwrite it with an empty one.
  const [restoring, setRestoring] = useState(Boolean(restored?.draft?.rows.length));
  const [show, setShow] = useState<Show>('all');
  const tableRef = useRef<HTMLDivElement>(null);
  const { busy, error, setError, run } = useAction();
  const { confirm, toast } = useFeedback();

  // A saved draft's table comes back with the current state of those nights, to mark what is new or changed.
  useEffect(() => {
    const saved = restored?.draft;
    if (!saved || saved.rows.length === 0) return;
    loadShifts(saved.rows[0].night, saved.rows[saved.rows.length - 1].night).then(
      (existing) =>
        setDraft({
          rows: saved.rows,
          existing: new Map(existing.map((s) => [`${s.night}/${s.slot}`, s])),
          left: new Map(saved.left),
        }),
      (e: Error) => setError(e.message),
    ).finally(() => setRestoring(false));
  }, [restored, setError]);

  const touched = changes.length > 0 || joiners.length > 0 || draft !== null;
  useEffect(() => {
    if (!start || restoring) return;
    if (!touched) {
      localStorage.removeItem(SAVED_KEY);
      return;
    }
    const saved: Saved = {
      savedAt: new Date().toISOString(),
      start,
      months,
      lengthBy,
      cycles,
      mode,
      customFrom,
      swapSlots,
      changes,
      joiners,
      draft: draft && { rows: draft.rows, left: [...draft.left] },
    };
    localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
  }, [start, months, lengthBy, cycles, mode, customFrom, swapSlots, changes, joiners, draft, touched, restoring]);

  function startOver() {
    localStorage.removeItem(SAVED_KEY);
    setChanges([]);
    setJoiners([]);
    setDraft(null);
    setShowRestored(false);
    applyDefaults();
  }

  // Default start: the first night nobody is on yet.
  const defaults = useMemo(() => (all.data ? defaultContinuationRange(all.data, israelToday()) : null), [all.data]);
  function applyDefaults() {
    setStart(defaults?.start ?? '');
    setMonths(DEFAULT_MONTHS);
    setLengthBy('cycles');
    setCycles(DEFAULT_CYCLES);
    setSwapSlots(true);
    setCustomFrom('');
    setDraft(null);
  }
  useEffect(() => {
    if (!defaults || start) return;
    setStart(defaults.start);
  }, [defaults, start]);

  const effectiveStart = start;
  // A rotation learns the line of turns from the ROTATION_LOOKBACK nights right before the new roster, so that
  // everyone in a long cycle is seen; the people in it (after leavers and joiners) set how long a round is.
  const queue = useMemo(
    () => (rotation && start ? rotationQueue(all.data ?? [], addDays(start, -ROTATION_LOOKBACK), addDays(start, -1)) : []),
    [rotation, all.data, start],
  );
  const line = useMemo(() => rotationLine(queue, changes, joiners), [queue, changes, joiners]);
  const end = !start
    ? ''
    : byCycles
      ? line.length > 0
        ? addDays(start, nightsForCycles(line.length, cycles) - 1)
        : ''
      : addDays(addMonths(start, months), -1);
  const length = start && end ? daysBetween(start, end) + 1 : 0;
  // The source. Copy: as many nights as the new roster, right before it (or from the chosen night).
  const from = rotation
    ? start && addDays(start, -ROTATION_LOOKBACK)
    : customFrom || (start && length > 0 ? addDays(start, -length) : '');
  const to = rotation ? start && addDays(start, -1) : from && length > 0 ? addDays(from, length - 1) : '';
  const sourceShifts = useMemo(
    () => (all.data ?? []).filter((s) => from && to && s.night >= from && s.night <= to),
    [all.data, from, to],
  );
  // What the new roster is compared with: the copied nights, or in a rotation the same number of nights before it.
  const compareFrom = start && length > 0 ? addDays(start, -length) : '';
  const compareShifts = useMemo(
    () =>
      rotation
        ? (all.data ?? []).filter((s) => compareFrom && s.night >= compareFrom && s.night < start)
        : sourceShifts,
    [rotation, all.data, sourceShifts, compareFrom, start],
  );
  const sourceNames = useMemo(
    () => [...counts(sourceShifts.map(planned)).keys()].sort((a, b) => a.localeCompare(b, 'he')),
    [sourceShifts],
  );
  const roster = useMemo(() => (names.data ?? []).map((n) => n.name), [names.data]);
  // People declared as joining or replacing someone are expected to be new names.
  const declared = useMemo(
    () => [
      ...joiners.map((j) => j.trim()),
      ...changes.flatMap((c) => (c.kind === 'replace' ? [c.to.trim()] : [])),
    ].filter(Boolean),
    [joiners, changes],
  );
  const suggestions = useMemo(() => [...new Set([...roster, ...declared])], [roster, declared]);

  function changed<T>(set: (v: T) => void) {
    return (v: T) => {
      set(v);
      setDraft(null);
    };
  }

  async function build() {
    setError(null);
    const bad = changes.find((c) => (c.kind === 'replace' ? !c.from || !c.to.trim() : !c.name));
    if (bad) {
      setError('יש שינוי אנשים שלא מולא עד הסוף.');
      return;
    }
    const clean = changes.map((c) => (c.kind === 'replace' ? { ...c, to: c.to.trim() } : c));
    const opts = { from, to, start: effectiveStart };
    const rows = rotation
      ? generateRotation(all.data ?? [], { ...opts, end, alternateSlots: swapSlots, changes: clean, joiners })
      : generateContinuation(all.data ?? [], { ...opts, swapSlots, changes: clean });
    if (rows.length === 0) {
      setError(rotation ? 'אין אף אחד בסבב: אין משמרות בתקופה שלפני הלוח החדש.' : 'אין משמרות בטווח שנבחר.');
      return;
    }
    // Copy: which emptied cells belonged to a leaver, to mark them until the admin fills them. In a rotation
    // the others cover a leaver's turns, so nothing is left open.
    const kept = rotation ? [] : generateContinuation(all.data ?? [], { ...opts, swapSlots, changes: clean.filter((c) => c.kind === 'replace') });
    const leavers = new Set(clean.filter((c) => c.kind === 'remove').map((c) => c.name.toLowerCase()));
    const left = new Map<string, string>();
    kept.forEach((r, i) => {
      for (const slot of ['slot1', 'slot2'] as const) {
        const was = r[slot];
        if (was && leavers.has(was.toLowerCase()) && rows[i][slot] === null) left.set(cellKey(r.night, slot), was);
      }
    });
    try {
      const existing = await loadShifts(rows[0].night, rows[rows.length - 1].night);
      setDraft({ rows, existing: new Map(existing.map((s) => [`${s.night}/${s.slot}`, s])), left });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function setCell(i: number, slot: SlotKey, value: string) {
    if (!draft) return;
    const rows = draft.rows.map((r, j) => (j === i ? { ...r, [slot]: value.trim() === '' ? null : value } : r));
    setDraft({ ...draft, rows });
  }

  async function create() {
    if (!draft) return;
    const rows = draft.rows.map((r) => ({ ...r, slot1: r.slot1?.trim() || null, slot2: r.slot2?.trim() || null }));
    const doubled = rows.filter((r) => r.slot1 && r.slot2 && r.slot1.toLowerCase() === r.slot2.toLowerCase());
    const unfilled = [...draft.left.keys()].filter((k) => {
      const [night, slot] = k.split('/') as [string, SlotKey];
      return !rows.find((r) => r.night === night)?.[slot];
    }).length;
    const unknown = [
      ...new Set(
        rows.flatMap((r) => [r.slot1, r.slot2]).filter((n): n is string => !!n && checkName(n, suggestions).status === 'new'),
      ),
    ];
    const toWrite = rows.filter((r) => rowState(r, draft.existing) !== 'same');
    const replacing = rows.filter((r) => rowState(r, draft.existing) === 'changed').length;
    const ok = await confirm({
      title: `ליצור לוח של ${rows.length} לילות?`,
      message: (
        <>
          <p>
            {formatDateRange(rows[0].night, rows[rows.length - 1].night, true)}. הלוח נשמר גם כשיבוץ וגם כלוח המקורי.
          </p>
          {replacing > 0 && <p>{replacing} לילות כבר קיימים ויוחלפו, ובקשות חילוף עליהם יבוטלו.</p>}
          {unfilled > 0 && (
            <p className="warning-note">
              {unfilled === 1 ? 'משמרת אחת של מי שעזב עדיין פנויה.' : `${unfilled} משמרות של מי שעזב עדיין פנויות.`}
            </p>
          )}
          {unknown.length > 0 && (
            <p className="warning-note">
              {unknown.length === 1 ? 'שם שלא ברשימה ייווצר כשם חדש' : `${unknown.length} שמות שלא ברשימה ייווצרו כשמות חדשים`}:{' '}
              {unknown.join(', ')}. אם זו טעות הקלדה, כדאי לתקן לפני היצירה.
            </p>
          )}
          {doubled.length > 0 && (
            <p className="warning-note">
              ב־{doubled.length} לילות אותו אדם רשום לשתי המשמרות ({doubled.map((r) => formatDate(r.night)).join(', ')}).
            </p>
          )}
        </>
      ),
      confirmLabel: 'יצירת הלוח',
    });
    if (!ok) return;
    run(
      async () => {
        for (let i = 0; i < toWrite.length; i += IMPORT_CHUNK) await api.adminImport(toWrite.slice(i, i + IMPORT_CHUNK));
      },
      () => {
        toast(`הלוח נוצר: ${rows.length} לילות`);
        localStorage.removeItem(SAVED_KEY);
        setChanges([]);
        setJoiners([]);
        setDraft(null);
      },
    );
  }

  const before = useMemo(() => counts(compareShifts.map(planned)), [compareShifts]);
  const after = useMemo(() => (draft ? counts(draft.rows.flatMap((r) => [r.slot1, r.slot2])) : null), [draft]);
  const people = after
    ? [...new Set([...before.keys(), ...after.keys(), ...joiners.filter(Boolean)])].sort(
        (a, b) => (after.get(b) ?? 0) - (after.get(a) ?? 0) || a.localeCompare(b, 'he'),
      )
    : [];
  const openCount = draft ? draft.rows.reduce((n, r) => n + (r.slot1 ? 0 : 1) + (r.slot2 ? 0 : 1), 0) : 0;
  // Average shifts per person in the new roster, so a joiner's load can be set close to everyone else's.
  const average = after && after.size > 0 ? [...after.values()].reduce((a, b) => a + b, 0) / after.size : 0;

  /** A cell needs the admin: empty, a name not on the roster, or the same person in both shifts. */
  function cellNeeds(row: ImportRow, slot: SlotKey): boolean {
    const name = row[slot]?.trim();
    if (!name) return true;
    if (checkName(name, suggestions).status === 'new') return true;
    const other = row[slot === 'slot1' ? 'slot2' : 'slot1']?.trim();
    return Boolean(other && other.toLowerCase() === name.toLowerCase());
  }
  const attentionCount = draft
    ? draft.rows.reduce((n, r) => n + (cellNeeds(r, 'slot1') ? 1 : 0) + (cellNeeds(r, 'slot2') ? 1 : 0), 0)
    : 0;

  /** Focuses the next cell that needs attention after the focused one (from the top when at the end). */
  function nextCell() {
    const cells = [...(tableRef.current?.querySelectorAll<HTMLInputElement>('[data-attention="1"] input') ?? [])];
    if (cells.length === 0) return;
    const at = cells.findIndex((c) => c === document.activeElement);
    const next = cells[(at + 1) % cells.length];
    next.scrollIntoView({ block: 'center', behavior: 'smooth' });
    next.focus({ preventScroll: true });
  }

  return (
    <section className="card">
      <h2>יצירת לוח המשך</h2>
      <p className="muted small">
        ממשיך את <strong>הלוח המקורי</strong> (לפני חילופים) מהמקום שבו הוא נגמר. לפני השמירה מוצגת טבלה שאפשר
        לערוך בה כל משמרת.
      </p>
      {showRestored && restored && (
        <p className="plan-banner small" role="status">
          נטענה הטיוטה שנשמרה ב־{new Date(restored.savedAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}.{' '}
          <button className="link small" onClick={startOver}>
            התחלה מחדש
          </button>
        </p>
      )}
      {all.loading && !all.data && <SkeletonList rows={2} />}
      {all.error && <p className="error">{all.error}</p>}

      {all.data && (
        <>
          <h3>הלוח החדש</h3>
          <div className="row wrap">
            <div className="field-group">
              <span className="field-label">איך לבנות</span>
              <div className="segmented" role="group" aria-label="איך לבנות">
                <button className={rotation ? 'selected' : undefined} onClick={() => changed(setMode)('rotation')}>
                  סבב
                </button>
                <button className={!rotation ? 'selected' : undefined} onClick={() => changed(setMode)('copy')}>
                  העתקת התקופה הקודמת
                </button>
              </div>
          </div>
          </div>
          <div className="row wrap">
            <DateField label="מתחיל ב־" value={start} onChange={changed(setStart)} />
            {rotation && (
              <div className="field-group">
                <span className="field-label">אורך לפי</span>
                <div className="segmented" role="group" aria-label="אורך לפי">
                  <button className={byCycles ? 'selected' : undefined} onClick={() => changed(setLengthBy)('cycles')}>
                    סבבים
                  </button>
                  <button className={!byCycles ? 'selected' : undefined} onClick={() => changed(setLengthBy)('months')}>
                    חודשים
                  </button>
                </div>
              </div>
            )}
            <div className="field-group">
              <span className="field-label">{byCycles ? 'כמה סבבים' : 'לכמה זמן'}</span>
              {byCycles ? (
                <div className="segmented" role="group" aria-label="כמה סבבים">
                  {CYCLE_CHOICES.map((c) => (
                    <button key={c} className={cycles === c ? 'selected' : undefined} onClick={() => changed(setCycles)(c)}>
                      {c === 1 ? 'סבב אחד' : c}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="segmented" role="group" aria-label="לכמה זמן">
                  {MONTH_CHOICES.map((m) => (
                    <button key={m} className={months === m ? 'selected' : undefined} onClick={() => changed(setMonths)(m)}>
                      {m === 1 ? 'חודש' : m === 2 ? 'חודשיים' : `${m} חודשים`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {byCycles && start && line.length === 0 && (
            <p className="warning-note small">אין אף אחד בסבב: אין משמרות בלוח המקורי ב־{ROTATION_LOOKBACK} הלילות שלפני הלוח החדש.</p>
          )}
          {end && (
            <p className="small">
              {byCycles && (
                <>
                  {cycles === 1 ? 'סבב אחד' : `${cycles} סבבים`} של {line.length} אנשים (כל אחד {cycles === 1 ? 'פעם אחת' : `${cycles} פעמים`}
                  ):{' '}
                </>
              )}
              <strong>
                {formatLongDate(start)} עד {formatLongDate(end)}
              </strong>{' '}
              <span className="nowrap">({length} לילות)</span>.
              {byCycles && (line.length * cycles) % 2 === 1 && (
                <span className="muted"> המשמרת השנייה בלילה האחרון פותחת את הסבב הבא.</span>
              )}
            </p>
          )}
          {from && to && rotation && (
            <p className="muted small">
              כולם בתור, והתור ממשיך מהמקום שבו נעצר בלוח המקורי ({formatDateRange(from, to, true)}
              {line.length > 0 ? `, ${line.length} אנשים בסבב` : ''}): מי ששמר הכי מזמן ראשון, ומי ששמר לאחרונה
              מחכה הכי הרבה. כך מי שקיבל משמרת נוספת בתקופה הקודמת לא יקבל שוב, וכל אחד מקבל אותו מספר משמרות,
              פלוס־מינוס אחת.
            </p>
          )}
          {from && to && !rotation && (
            <p className="muted small">
              {customFrom ? 'הסדר נלקח מהלוח המקורי של ' : 'מעתיק כמו שהוא את הלוח המקורי של '}
              {length} הלילות {customFrom ? 'שבין' : 'שלפני כן'}, {formatDateRange(from, to, true)}
              {sourceNames.length > 0 ? ` (${sourceNames.length} אנשים)` : ''}, בלי קשר ליום בשבוע. מי שקיבל משמרת
              נוספת בתקופה הקודמת יקבל אותה שוב.
            </p>
          )}
          {from && to && sourceShifts.length === 0 && (
            <p className="warning-note small">אין משמרות בתקופה הזאת, אז אין סדר להמשיך. כדאי לבחור תאריך התחלה אחר.</p>
          )}
          <label className="toggle-row">
            <input type="checkbox" checked={swapSlots} onChange={(e) => changed(setSwapSlots)(e.target.checked)} />
            <span>
              {rotation
                ? 'החלפת שעות בכל סבב: כל אחד מקבל את המשמרת השנייה מזו שהייתה לו בפעם הקודמת (מי שהיה ב־00:00 יהיה ב־03:00, ולהפך)'
                : 'החלפת משמרת ראשונה ושנייה (מי שהיה ב־00:00 יעבור ל־03:00, ולהפך)'}
            </span>
          </label>

          {!rotation && (
            <details className="advanced" open={Boolean(customFrom)}>
              <summary>
                <strong>מתקדם:</strong> להעתיק את הסדר מתקופה אחרת
              </summary>
              <p className="muted small">
                במקום הלילות שממש לפני הלוח החדש: בוחרים מאיזה לילה להתחיל להעתיק, והסדר יילקח מ־{length || 'אותו מספר'}{' '}
                לילות מאותו לילה והלאה.
              </p>
              <div className="row wrap">
                <DateField label="להעתיק החל מ־" value={customFrom} onChange={changed(setCustomFrom)} />
                {customFrom && (
                  <button className="link small" onClick={() => changed(setCustomFrom)('')}>
                    חזרה ללילות שלפני הלוח החדש
                  </button>
                )}
              </div>
            </details>
          )}

          <h3>שינויים באנשים</h3>
          {changes.length === 0 && joiners.length === 0 && (
            <p className="muted small">אין שינויים: כולם ממשיכים כמו במקור.</p>
          )}
          <datalist id="continuation-names">
            {suggestions.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <ul className="people-changes">
            {changes.map((c, i) => (
              <li key={`c${i}`}>
                {c.kind === 'replace' ? (
                  <>
                    <span className="small">החלפה:</span>
                    <select
                      value={c.from}
                      onChange={(e) => changed(setChanges)(changes.map((x, j) => (j === i ? { ...c, from: e.target.value } : x)))}
                    >
                      <option value="">מי</option>
                      {sourceNames.map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                    <span>←</span>
                    <RosterNameField
                      value={c.to}
                      onChange={(v) => changed(setChanges)(changes.map((x, j) => (j === i ? { ...c, to: v } : x)))}
                      roster={roster}
                      listId="continuation-names"
                      placeholder="מי במקום"
                      label="מי מחליף"
                      expectNew
                      newNote="שם חדש: יתווסף לרשימה"
                    />
                  </>
                ) : (
                  <>
                    <span className="small">עזיבה:</span>
                    <select
                      value={c.name}
                      onChange={(e) => changed(setChanges)(changes.map((x, j) => (j === i ? { ...c, name: e.target.value } : x)))}
                    >
                      <option value="">מי</option>
                      {sourceNames.map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                    <span className="muted small">
                      {rotation
                        ? 'יוצא מהסבב, והאחרים מכסים את התורות שלו'
                        : 'המשמרות נשארות פנויות ומסומנות, ואת השיבוץ קובעים בטבלה'}
                    </span>
                  </>
                )}
                <button
                  className="icon small-icon"
                  aria-label="הסרת השינוי"
                  onClick={() => changed(setChanges)(changes.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              </li>
            ))}
            {joiners.map((name, i) => (
              <li key={`j${i}`}>
                <span className="small">הצטרפות:</span>
                <RosterNameField
                  value={name}
                  onChange={(v) => (rotation ? changed(setJoiners) : setJoiners)(joiners.map((x, j) => (j === i ? v : x)))}
                  roster={roster}
                  listId="continuation-names"
                  placeholder="שם"
                  label="מי מצטרף"
                  expectNew
                  newNote="שם חדש: יתווסף לרשימה"
                />
                <span className="muted small">
                  {after && name.trim()
                    ? `שובצו בטבלה: ${after.get(name.trim()) ?? 0} · ממוצע: ${average.toFixed(1)}`
                    : rotation
                      ? 'נכנס לסוף התור'
                      : 'את המשמרות קובעים בטבלה בתצוגה המקדימה'}
                </span>
                <button
                  className="icon small-icon"
                  aria-label="הסרת השינוי"
                  onClick={() => (rotation ? changed(setJoiners) : setJoiners)(joiners.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="row wrap">
            <button className="small" onClick={() => changed(setChanges)([...changes, { kind: 'replace', from: '', to: '' }])}>
              + החלפת אדם
            </button>
            <button className="small" onClick={() => changed(setChanges)([...changes, { kind: 'remove', name: '' }])}>
              + מישהו עזב
            </button>
            <button className="small" onClick={() => setJoiners([...joiners, ''])}>
              + מישהו הצטרף
            </button>
          </div>

          <div className="row">
            <button className="primary" disabled={!end || busy} onClick={build}>
              תצוגה מקדימה לעריכה
            </button>
          </div>
          {error && <p className="error">{error}</p>}
        </>
      )}

      {draft && after && (
        <>
          <h3>תצוגה מקדימה</h3>
          <div className="table-wrap">
            <table className="preview">
              <thead>
                <tr>
                  <th>שם</th>
                  <th>{rotation ? `ב־${length} הלילות הקודמים` : 'בלוח המקורי'}</th>
                  <th>בלוח החדש</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p} className={(before.get(p) ?? 0) !== (after.get(p) ?? 0) ? 'state-changed' : undefined}>
                    <td>{p}</td>
                    <td>{before.get(p) ?? 0}</td>
                    <td>
                      <strong>{after.get(p) ?? 0}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small">
            ממוצע בלוח החדש: <strong>{average.toFixed(1)}</strong> משמרות לאדם · משמרות פנויות: <strong>{openCount}</strong>
            {draft.left.size > 0 && ' · המשמרות של מי שעזב מסומנות בצהוב'}. כל תא אפשר לערוך: בחירה מהרשימה או
            הקלדת שם (ריק = פנוי).
          </p>
          <div className="row wrap draft-tools">
            <div className="segmented" role="group" aria-label="אילו לילות להציג">
              <button className={show === 'all' ? 'selected' : undefined} onClick={() => setShow('all')}>
                הכול
              </button>
              <button className={show === 'attention' ? 'selected' : undefined} onClick={() => setShow('attention')}>
                דורשות טיפול ({attentionCount})
              </button>
              <button className={show === 'changed' ? 'selected' : undefined} onClick={() => setShow('changed')}>
                חדשים ושינויים
              </button>
            </div>
            <button className="small" disabled={attentionCount === 0} onClick={nextCell}>
              לתא הבא שדורש טיפול
            </button>
          </div>
          {show === 'attention' && attentionCount === 0 && <p className="success small">אין תאים שדורשים טיפול.</p>}
          <div className="table-wrap" ref={tableRef}>
            <table className="preview editable">
              <thead>
                <tr>
                  <th>תאריך</th>
                  <th>{SLOT_HOURS[1]}</th>
                  <th>{SLOT_HOURS[2]}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {draft.rows.map((row, i) => {
                  const state = rowState(row, draft.existing);
                  const needs = cellNeeds(row, 'slot1') || cellNeeds(row, 'slot2');
                  if (show === 'attention' && !needs) return null;
                  if (show === 'changed' && state === 'same') return null;
                  return (
                    <tr key={row.night} className={`state-${state}`}>
                      <td>
                        {formatDate(row.night)}
                        <div className="muted small">{nightLabel(row.night)}</div>
                      </td>
                      {(['slot1', 'slot2'] as const).map((slot) => {
                        const leaver = draft.left.get(cellKey(row.night, slot));
                        return (
                          <td key={slot} className={leaver && !row[slot] ? 'cell-left' : undefined}>
                            <span className="cell-field" data-attention={cellNeeds(row, slot) ? '1' : '0'}>
                              <RosterNameField
                                value={row[slot] ?? ''}
                                onChange={(v) => setCell(i, slot, v)}
                                roster={suggestions}
                                listId="continuation-names"
                                placeholder="פנוי"
                                label={`${formatDate(row.night)} ${SLOT_HOURS[slot === 'slot1' ? 1 : 2]}`}
                                compact
                                newNote="לא ברשימה"
                              />
                            </span>
                            {leaver && <div className="small muted">היה: {leaver} · עזיבה</div>}
                          </td>
                        );
                      })}
                      <td className="small">{state === 'new' ? 'חדש' : state === 'changed' ? 'שינוי' : 'זהה'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button className="primary" disabled={busy} onClick={create}>
              יצירת הלוח ({draft.rows.length} לילות)
            </button>
            <button disabled={busy} onClick={() => setDraft(null)}>
              סגירת הטבלה
            </button>
            <button className="link small danger" disabled={busy} onClick={startOver}>
              מחיקת הטיוטה
            </button>
          </div>
        </>
      )}
    </section>
  );
}
