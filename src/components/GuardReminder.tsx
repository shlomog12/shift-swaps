import { useEffect, useRef, useState } from 'react';
import { api, type GuardReminder } from '../lib/api';
import { addDays, formatDate, nightLabel, SLOT_HOURS } from '../lib/dates';
import { useFocusTrap } from '../lib/focusTrap';
import { useAction, usePhoneOf, useQuery } from '../lib/hooks';
import { DEFAULT_TEMPLATE, PLACEHOLDERS, fillTemplate, reminderNight } from '../lib/guardReminder';
import { loadShifts } from '../lib/queries';
import type { Shift } from '../lib/types';
import { useFeedback } from './Feedback';
import { SkeletonList } from './Skeleton';
import { WhatsAppButton } from './SwapRequests';

/**
 * The night's two guards, each with the admin's message ready to edit and a button that opens a WhatsApp chat
 * with that guard. Opened from the daily reminder notice (or from the settings, to try it).
 */
export function GuardReminderSheet({ night: initial, onClose }: { night?: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  const [night, setNight] = useState(() => initial ?? reminderNight());
  const shifts = useQuery(() => loadShifts(night, night), [night]);
  const settings = useQuery(api.myGuardReminder, []);
  const template = settings.data?.template || DEFAULT_TEMPLATE;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const guards = (shifts.data ?? []).filter((s) => s.assignee);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="sheet guard-reminder"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guard-reminder-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <div>
            <h2 id="guard-reminder-title">תזכורת לשומרים</h2>
            <p className="muted small">אפשר לערוך את ההודעה, ואז ללחוץ כדי לפתוח שיחה בוואטסאפ עם כל שומר.</p>
          </div>
          <button className="icon" aria-label="סגירה" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="guard-night">
          <button className="icon" aria-label="הלילה הקודם" onClick={() => setNight(addDays(night, -1))}>
            ›
          </button>
          <div>
            <strong>{nightLabel(night)}</strong>
            <span className="muted small"> · {formatDate(night)}</span>
          </div>
          <button className="icon" aria-label="הלילה הבא" onClick={() => setNight(addDays(night, 1))}>
            ‹
          </button>
        </div>
        {(shifts.loading || settings.loading) && !shifts.data && <SkeletonList rows={2} />}
        {shifts.error && <p className="error small">{shifts.error}</p>}
        {shifts.data && guards.length === 0 && <p className="empty">אין שומרים רשומים בלילה הזה.</p>}
        {shifts.data && !settings.loading && (
          <ul className="guard-list">
            {guards.map((shift) => (
              <GuardMessage key={`${night}_${shift.slot}_${template}`} shift={shift} template={template} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function GuardMessage({ shift, template }: { shift: Shift; template: string }) {
  const name = shift.assignee ?? '';
  const phone = usePhoneOf()(name);
  const [text, setText] = useState(() => fillTemplate(template, { name, night: shift.night, slot: shift.slot }));
  const [opened, setOpened] = useState(false);
  return (
    <li className="guard-item">
      <div className="guard-head">
        <strong>{name}</strong>
        <span className="muted small">{SLOT_HOURS[shift.slot]}</span>
        {opened && <span className="guard-opened small">✓ נפתח</span>}
      </div>
      <textarea
        rows={3}
        value={text}
        maxLength={1000}
        aria-label={`ההודעה ל${name}`}
        onChange={(e) => setText(e.target.value)}
      />
      {!phone && (
        <p className="warning-note small">
          ל{name} אין מספר באפליקציה: וואטסאפ ייפתח עם ההודעה, ובוחרים בו את איש הקשר.
        </p>
      )}
      <span onClick={() => setOpened(true)}>
        <WhatsAppButton text={text} phone={phone} label={phone ? `שליחה ל${name}` : 'פתיחה בוואטסאפ'} />
      </span>
    </li>
  );
}

/**
 * Admin setting: whether to get the daily reminder (saved at once, like the other notice), and, once on, a short
 * summary of the time and message that opens an editor.
 */
export function GuardReminderSettings({ onOpen }: { onOpen?: () => void }) {
  const saved = useQuery(api.myGuardReminder, []);
  const [draft, setDraft] = useState<GuardReminder | null>(null);
  const { busy, error, run } = useAction();
  const { toast } = useFeedback();
  const textRef = useRef<HTMLTextAreaElement>(null);

  if (!saved.data) return null;
  const current: GuardReminder = { ...saved.data, template: saved.data.template || DEFAULT_TEMPLATE };

  const save = (next: GuardReminder, message: string) =>
    run(
      () => api.setGuardReminder(next),
      () => {
        toast(message);
        setDraft(null);
      },
    );

  function insert(key: string) {
    if (!draft) return;
    const area = textRef.current;
    const at = area?.selectionStart ?? draft.template.length;
    const end = area?.selectionEnd ?? at;
    setDraft({ ...draft, template: draft.template.slice(0, at) + key + draft.template.slice(end) });
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(at + key.length, at + key.length);
    });
  }

  const which = (time: string) => (time < '06:00' ? 'על הלילה שכבר התחיל' : 'על הלילה הקרוב');

  return (
    <>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={current.enabled}
          disabled={busy}
          onChange={(e) => {
            const on = e.target.checked;
            save({ ...current, enabled: on }, on ? `התזכורת תגיע כל יום ב־${current.send_time}` : 'התזכורת כובתה');
          }}
        />
        <span>תזכורת לשלוח לשומרי הלילה הודעה בוואטסאפ</span>
      </label>
      {current.enabled && !draft && (
        <div className="guard-summary">
          <p>
            <strong>כל יום ב־{current.send_time}</strong>
            <span className="muted small"> · {which(current.send_time)}</span>
          </p>
          <p className="muted small guard-preview">
            {fillTemplate(current.template, { name: 'ישראלי', night: reminderNight(), slot: 1 })}
          </p>
          <div className="guard-actions">
            <button type="button" onClick={() => setDraft(current)}>
              עריכה
            </button>
            {onOpen && (
              <button type="button" onClick={onOpen}>
                פתיחת המסך עכשיו
              </button>
            )}
          </div>
        </div>
      )}
      {draft && (
        <div className="guard-summary guard-settings">
          <label className="guard-time">
            <span>שעה</span>
            <input
              type="time"
              value={draft.send_time}
              onChange={(e) => setDraft({ ...draft, send_time: e.target.value })}
            />
            {draft.send_time && <span className="muted small">{which(draft.send_time)}</span>}
          </label>
          <label htmlFor="guard-template">ההודעה</label>
          <textarea
            id="guard-template"
            ref={textRef}
            rows={3}
            maxLength={1000}
            value={draft.template}
            onChange={(e) => setDraft({ ...draft, template: e.target.value })}
          />
          <div className="placeholder-chips" aria-label="הוספה להודעה">
            {PLACEHOLDERS.map((p) => (
              <button key={p.key} type="button" className="chip" title={p.meaning} onClick={() => insert(p.key)}>
                {p.key}
              </button>
            ))}
          </div>
          <p className="muted small guard-preview">
            לדוגמה: {fillTemplate(draft.template, { name: 'ישראלי', night: reminderNight(), slot: 1 })}
          </p>
          <div className="guard-actions">
            <button
              className="primary"
              disabled={busy || !draft.send_time}
              onClick={() => save(draft, `נשמר. התזכורת תגיע כל יום ב־${draft.send_time}`)}
            >
              שמירה
            </button>
            <button type="button" disabled={busy} onClick={() => setDraft(null)}>
              ביטול
            </button>
          </div>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </>
  );
}
