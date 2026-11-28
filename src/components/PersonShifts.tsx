import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { hasStarted } from '../lib/dates';
import { useFocusTrap } from '../lib/focusTrap';
import { sameName, useMe, useQuery, useRoster } from '../lib/hooks';
import { similarNames } from '../lib/similar';
import { ByWeek, ShiftListItem } from './Board';
import { SkeletonChips, SkeletonList } from './Skeleton';
import { WhatsAppButton } from './SwapRequests';

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
}

/** "Whose shifts?": a searchable list of roster names. */
export function PersonPicker({ onPick, onClose }: { onPick: (name: string) => void; onClose: () => void }) {
  const names = useQuery(api.rosterNames, []);
  const [filter, setFilter] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  useEscape(onClose);

  const all = names.data ?? [];
  const term = filter.trim();
  const visible = useMemo(() => {
    const direct = all.filter((n) => n.name.includes(term));
    if (!term || direct.length > 0) return direct;
    const like = new Set(similarNames(term, all.map((n) => n.name), 5));
    return all.filter((n) => like.has(n.name));
  }, [all, term]);

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="dialog name-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="person-picker-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="person-picker-title">המשמרות של…</h2>
        <input
          type="search"
          placeholder="חיפוש שם"
          value={filter}
          autoFocus
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && visible.length === 1) onPick(visible[0].name);
          }}
        />
        {names.loading && !names.data && <SkeletonChips count={6} />}
        {names.error && <p className="error">{names.error}</p>}
        <div className="name-list">
          {visible.map((n) => (
            <button key={n.name} className="chip" onClick={() => onPick(n.name)}>
              {n.name}
            </button>
          ))}
          {term && visible.length === 0 && <p className="muted small">לא נמצא שם כזה ברשימה.</p>}
        </div>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            ביטול
          </button>
        </div>
      </div>
    </div>
  );
}

/** All upcoming shifts of one person, by week; a shift opens its sheet. */
export function PersonShiftsSheet({
  name,
  onClose,
  onChangePerson,
}: {
  name: string;
  onClose: () => void;
  onChangePerson: () => void;
}) {
  const me = useMe();
  const { upcoming } = useRoster();
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  useEscape(onClose);
  const mine = me.isMine(name);
  const shifts = (upcoming.data ?? []).filter((s) => sameName(s.assignee, name) && !hasStarted(s.night, s.slot));

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="person-shifts-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <div>
            <h2 id="person-shifts-title">{mine ? 'המשמרות שלי' : `המשמרות של ${name}`}</h2>
            <p className="muted small">
              {upcoming.data
                ? shifts.length === 0
                  ? 'אין משמרות קרובות.'
                  : shifts.length === 1
                    ? 'משמרת אחת קרובה.'
                    : `${shifts.length} משמרות קרובות.`
                : ' '}
            </p>
          </div>
          <button className="icon" aria-label="סגירה" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="row wrap">
          <button className="small" onClick={onChangePerson}>
            מישהו אחר
          </button>
          {!mine && <WhatsAppButton className="small" text={`היי ${name}, `} label={`הודעה ל${name}`} to={name} />}
        </div>
        {upcoming.loading && !upcoming.data && <SkeletonList rows={4} />}
        {upcoming.error && <p className="error">{upcoming.error}</p>}
        <ByWeek
          shifts={shifts}
          render={(s) => <ShiftListItem key={`${s.night}/${s.slot}`} shift={s} />}
        />
      </div>
    </div>
  );
}
