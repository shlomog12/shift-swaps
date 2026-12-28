import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatDate, formatShortDate, monthName, plural, slotTime } from '../lib/dates';
import { useFocusTrap } from '../lib/focusTrap';
import { sameName, useAction, useMe, usePhoneOf, useQuery, useRefresh } from '../lib/hooks';
import { loadShifts } from '../lib/queries';
import { editText, editUndoneText, peopleToTell, rebase, setChange, type RosterChange } from '../lib/rosterEdit';
import { appLink } from '../lib/share';
import { similarNames } from '../lib/similar';
import type { Shift } from '../lib/types';
import { useFeedback } from './Feedback';
import { ChevronLeftIcon, ChevronRightIcon } from './Icons';
import { SkeletonChips } from './Skeleton';

interface Props {
  draft: RosterChange[];
  setDraft: (draft: RosterChange[]) => void;
  /** The shift being changed (as it really is now), or null. */
  picking: Shift | null;
  onPicked: () => void;
  /** The month shown, "YYYY-MM", and moving to the one before or after it. */
  month: string;
  onStep: (delta: 1 | -1) => void;
  /** Leaves the edit mode. */
  onExit: () => void;
}

/**
 * The edit mode of the calendar: tapping a shift asks who will do it, and the bar at the bottom saves all the
 * changes together. For swaps already agreed between people, so nobody has to approve.
 */
export function RosterEdit({ draft, setDraft, picking, onPicked, month, onStep, onExit }: Props) {
  const { confirm } = useFeedback();
  const [reviewing, setReviewing] = useState(false);

  // Closing the browser tab would lose the changes.
  useEffect(() => {
    if (draft.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draft.length]);

  async function cancel() {
    if (
      draft.length > 0 &&
      !(await confirm({
        title: 'לצאת בלי לשמור?',
        message: 'השינויים שסימנת לא יישמרו.',
        confirmLabel: 'יציאה בלי שמירה',
        cancelLabel: 'המשך עריכה',
        danger: true,
      }))
    )
      return;
    onExit();
  }

  return (
    <>
      <div className="edit-bar" role="region" aria-label="עריכת הסידור">
        <span role="status">
          {draft.length === 0 ? 'לוחצים על משמרת ובוחרים מי ישמור' : <strong>{plural(draft.length, 'שינוי אחד', 'שינויים')}</strong>}
        </span>
        <div className="edit-month" role="group" aria-label="מעבר חודש">
          <button className="icon" aria-label="החודש הקודם" onClick={() => onStep(-1)}>
            <ChevronRightIcon />
          </button>
          {monthName(month)}
          <button className="icon" aria-label="החודש הבא" onClick={() => onStep(1)}>
            <ChevronLeftIcon />
          </button>
        </div>
        <button onClick={cancel}>{draft.length === 0 ? 'יציאה' : 'ביטול'}</button>
        {draft.length > 0 && (
          <button className="primary" onClick={() => setReviewing(true)}>
            שמירה
          </button>
        )}
      </div>
      {picking && (
        <GuardPicker
          shift={picking}
          draft={draft}
          onPick={(name) => {
            setDraft(setChange(draft, picking, name));
            onPicked();
          }}
          onClose={onPicked}
        />
      )}
      {reviewing && (
        <Review draft={draft} setDraft={setDraft} onClose={() => setReviewing(false)} onSaved={onExit} />
      )}
    </>
  );
}

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
}

function GuardPicker({
  shift,
  draft,
  onPick,
  onClose,
}: {
  shift: Shift;
  draft: RosterChange[];
  onPick: (name: string) => void;
  onClose: () => void;
}) {
  const me = useMe();
  const names = useQuery(api.rosterNames, []);
  const [filter, setFilter] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  useEscape(onClose);

  const chosen = draft.find((c) => c.night === shift.night && c.slot === shift.slot)?.to ?? shift.assignee;
  const term = filter.trim();
  const all = useMemo(() => (names.data ?? []).map((n) => n.name), [names.data]);
  const visible = useMemo(() => {
    if (term) {
      const direct = all.filter((n) => n.includes(term));
      return direct.length > 0 ? direct : similarNames(term, all, 5);
    }
    // Most likely first: whoever is on the shift now, me, and the people already in this swap.
    const likely = [shift.assignee, me.profile.display_name, ...draft.flatMap((c) => [c.from, c.to])];
    const first = all.filter((n) => likely.some((l) => sameName(l, n)));
    first.sort((a, b) => likely.findIndex((l) => sameName(l, a)) - likely.findIndex((l) => sameName(l, b)));
    return [...first, ...all.filter((n) => !first.includes(n))];
  }, [all, term, shift.assignee, me.profile.display_name, draft]);

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="dialog name-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guard-picker-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="guard-picker-title">מי ישמור?</h2>
        <p className="muted small">
          {formatDate(shift.night)} · {slotTime(shift.night, shift.slot)}
        </p>
        <input type="search" placeholder="חיפוש שם" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {names.loading && !names.data && <SkeletonChips count={6} />}
        {names.error && <p className="error">{names.error}</p>}
        <div className="name-list stacked">
          {visible.map((n) => (
            <button key={n} className={sameName(n, chosen) ? 'chip selected' : 'chip'} onClick={() => onPick(n)}>
              {n}
              {me.isMine(n) && <span className="guard-hint"> (אני)</span>}
              {sameName(n, shift.assignee) && <span className="guard-hint"> (רשום עכשיו)</span>}
            </button>
          ))}
          {term && visible.length === 0 && <p className="muted small">לא נמצא שם כזה ברשימה.</p>}
        </div>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            סגירה
          </button>
        </div>
      </div>
    </div>
  );
}

/** What is about to be saved. Stays open when the server refuses, showing what someone else changed. */
function Review({
  draft,
  setDraft,
  onClose,
  onSaved,
}: {
  draft: RosterChange[];
  setDraft: (draft: RosterChange[]) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const me = useMe();
  const { busy, error, run } = useAction();
  const { refresh } = useRefresh();
  const { toast, toastUndo, shareOffer } = useFeedback();
  const phoneOf = usePhoneOf();
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  useEscape(onClose);
  const people = peopleToTell(draft, me.isMine);

  /** A WhatsApp button per person, up until each was sent or the bar was closed. */
  function offerToTell(textFor: (person: string) => string, message: string) {
    const [first, ...others] = people.map((name) => ({
      label: `עדכון ל${name}`,
      text: textFor(name),
      phone: phoneOf(name),
    }));
    if (!first) return;
    shareOffer({ ...first, message, sticky: true, more: others, moreMessage: 'נשאר לעדכן גם את:' });
  }

  async function undo(edit: string) {
    try {
      await api.undoRosterEdit(edit);
      toast('השינויים בוטלו, והסידור חזר למה שהיה');
      offerToTell((p) => editUndoneText(draft, p, appLink()), 'אם כבר שלחת הודעה, כדאי לעדכן שהשינוי בוטל');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      refresh();
    }
  }

  function save() {
    let edit = '';
    run(
      async () => {
        try {
          edit = await api.editRoster(draft);
        } catch (e) {
          // Show who is on the shifts now, so the person can decide again.
          const current = await loadShifts(draft[0].night, draft[draft.length - 1].night).catch(() => null);
          if (current) setDraft(rebase(draft, current));
          throw e;
        }
      },
      () => {
        onSaved();
        toastUndo('הסידור עודכן', () => undo(edit));
        offerToTell((p) => editText(draft, p, appLink()), 'חשוב לעדכן בוואטסאפ את מי שהמשמרות שלו השתנו');
      },
    );
  }

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-review-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="edit-review-title">לשמור את השינויים?</h2>
        <ul className="edit-changes">
          {draft.map((c) => (
            <li key={`${c.night}/${c.slot}`}>
              <span className="muted small">
                {formatShortDate(c.night)} · {slotTime(c.night, c.slot)}
              </span>
              <span>
                {c.from ?? 'פנוי'} ← <strong>{c.to}</strong>
              </span>
              {c.staleFrom !== undefined && (
                <span className="warning-note small">
                  השתנה בינתיים: היה {c.staleFrom ?? 'פנוי'}, ועכשיו {c.from ?? 'פנוי'}
                </span>
              )}
              {c.closesRequest && <span className="warning-note small">בקשת החילוף הפתוחה של {c.from} תיסגר</span>}
            </li>
          ))}
        </ul>
        {draft.length === 0 && <p className="muted">כל השינויים האלה כבר מופיעים בסידור.</p>}
        {people.length > 0 && <p className="muted small">אחרי השמירה אפשר יהיה לעדכן בוואטסאפ את {people.join(', ')}.</p>}
        {error && <p className="error">{error}</p>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            חזרה לעריכה
          </button>
          <button type="button" className="primary" disabled={busy || draft.length === 0} onClick={save}>
            שמירה
          </button>
        </div>
      </div>
    </div>
  );
}
