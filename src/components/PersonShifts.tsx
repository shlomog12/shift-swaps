import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { hasStarted } from '../lib/dates';
import { useFocusTrap } from '../lib/focusTrap';
import { sameName, useMe, useQuery, useRoster } from '../lib/hooks';
import { similarNames } from '../lib/similar';
import { ByWeek, ShiftListItem } from './Board';
import { SkeletonChips, SkeletonList } from './Skeleton';
import { WhatsAppButton } from './SwapRequests';

const PICKED_KEY = 'people-picked';

/** The names chosen last time, so "המשמרות של…" opens on the people who interest this user. */
function readPicked(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(PICKED_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * "המשמרות של…": pick one or more people (search, tap to add or remove) and see their upcoming shifts right
 * below, by week, as the choice changes. The choice is kept for next time. Opening a shift keeps this sheet
 * underneath, so closing the shift comes back here.
 */
export function PeopleShiftsSheet({
  initial,
  covered,
  onClose,
}: {
  /** Open on this person only (from a shift's "all shifts of"); otherwise the people chosen last time. */
  initial?: string;
  /** A shift sheet is open on top: Escape belongs to it. */
  covered: boolean;
  onClose: () => void;
}) {
  const me = useMe();
  const { upcoming } = useRoster();
  const names = useQuery(api.rosterNames, []);
  const [picked, setPicked] = useState<string[]>(() => (initial ? [initial] : readPicked()));
  const [filter, setFilter] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);

  useEffect(() => {
    localStorage.setItem(PICKED_KEY, JSON.stringify(picked));
  }, [picked]);

  useEffect(() => {
    if (covered) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, covered]);

  const all = names.data ?? [];
  const term = filter.trim();
  const visible = useMemo(() => {
    const direct = all.filter((n) => n.name.includes(term));
    if (!term || direct.length > 0) return direct;
    const like = new Set(similarNames(term, all.map((n) => n.name), 5));
    return all.filter((n) => like.has(n.name));
  }, [all, term]);

  const isPicked = (name: string) => picked.some((p) => sameName(p, name));
  function toggle(name: string) {
    setPicked((list) => (list.some((p) => sameName(p, name)) ? list.filter((p) => !sameName(p, name)) : [...list, name]));
    setFilter('');
  }

  const shifts = (upcoming.data ?? []).filter(
    (s) => s.assignee && isPicked(s.assignee) && !hasStarted(s.night, s.slot),
  );
  const single = picked.length === 1 ? picked[0] : null;
  const title = single ? (me.isMine(single) ? 'המשמרות שלי' : `המשמרות של ${single}`) : 'המשמרות של…';

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="people-shifts-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <div>
            <h2 id="people-shifts-title">{title}</h2>
            <p className="muted small">אפשר לבחור כמה אנשים. לחיצה נוספת על שם מסירה אותו.</p>
          </div>
          <button className="icon" aria-label="סגירה" onClick={onClose}>
            ✕
          </button>
        </header>

        <input
          type="search"
          placeholder="חיפוש שם"
          value={filter}
          aria-label="חיפוש שם"
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && visible.length === 1) toggle(visible[0].name);
          }}
        />
        {names.loading && !names.data && <SkeletonChips count={8} />}
        {names.error && <p className="error">{names.error}</p>}
        <div className="name-list people-list" role="group" aria-label="שמות">
          {visible.map((n) => {
            const on = isPicked(n.name);
            return (
              <button
                key={n.name}
                className={on ? 'chip selected' : 'chip'}
                aria-pressed={on}
                onClick={() => toggle(n.name)}
              >
                {on && '✓ '}
                {n.name}
              </button>
            );
          })}
          {term && visible.length === 0 && <p className="muted small">לא נמצא שם כזה ברשימה.</p>}
        </div>

        {picked.length > 0 && (
          <div className="picked-row">
            <span className="small muted">נבחרו:</span>
            {picked.map((p) => (
              <button key={p} className="chip selected small" onClick={() => toggle(p)} aria-label={`הסרת ${p}`}>
                {p} ✕
              </button>
            ))}
            {picked.length > 1 && (
              <button className="link small" onClick={() => setPicked([])}>
                ניקוי
              </button>
            )}
          </div>
        )}

        <section className="people-results" aria-live="polite">
          {picked.length === 0 ? (
            <p className="empty">בוחרים שם אחד או יותר, והמשמרות שלהם יופיעו כאן.</p>
          ) : (
            <>
              <div className="row wrap">
                <p className="small">
                  <strong>
                    {shifts.length === 0
                      ? 'אין משמרות קרובות'
                      : shifts.length === 1
                        ? 'משמרת אחת קרובה'
                        : `${shifts.length} משמרות קרובות`}
                  </strong>
                  {picked.length > 1 && ` ל־${picked.length} אנשים`}
                </p>
                {single && !me.isMine(single) && (
                  <WhatsAppButton className="small" text={`היי ${single}, `} label={`הודעה ל${single}`} to={single} />
                )}
              </div>
              {upcoming.loading && !upcoming.data && <SkeletonList rows={4} />}
              {upcoming.error && <p className="error">{upcoming.error}</p>}
              <ByWeek shifts={shifts} render={(s) => <ShiftListItem key={`${s.night}/${s.slot}`} shift={s} />} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
