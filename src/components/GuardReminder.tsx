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

/** Admin setting: whether to get the daily reminder, at what time, and the message. */
export function GuardReminderSettings({ onOpen }: { onOpen?: () => void }) {
  const saved = useQuery(api.myGuardReminder, []);
  const [draft, setDraft] = useState<GuardReminder | null>(null);
  const { busy, error, run } = useAction();
  const { toast } = useFeedback();
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (saved.data) setDraft({ ...saved.data, template: saved.data.template || DEFAULT_TEMPLATE });
  }, [saved.data]);

  if (!saved.data || !draft) return null;
  const changed =
    draft.enabled !== saved.data.enabled ||
    draft.send_time !== saved.data.send_time ||
    draft.template !== (saved.data.template || DEFAULT_TEMPLATE);

  function insert(key: string) {
    const area = textRef.current;
    const at = area?.selectionStart ?? draft!.template.length;
    const end = area?.selectionEnd ?? at;
    setDraft({ ...draft!, template: draft!.template.slice(0, at) + key + draft!.template.slice(end) });
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(at + key.length, at + key.length);
    });
  }

  const save = () =>
    run(
      () => api.setGuardReminder(draft),
      () => toast(draft.enabled ? `התזכורת תגיע כל יום ב־${draft.send_time}` : 'התזכורת כובתה'),
    );

  return (
    <div className="guard-settings">
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
        />
        <span>
          תזכורת יומית לשלוח לשומרי הלילה הודעה בוואטסאפ
          <span className="muted small"> (בטלפון, אם ההתראות מופעלות, ובפעמון)</span>
        </span>
      </label>
      {draft.enabled && (
        <>
          <label className="guard-time">
            שעה
            <input
              type="time"
              value={draft.send_time}
              onChange={(e) => setDraft({ ...draft, send_time: e.target.value })}
            />
          </label>
          <p className="muted small">
            עד 06:00 התזכורת היא על הלילה שכבר התחיל; משעה 06:00 ואילך, על הלילה הבא.
          </p>
          <label htmlFor="guard-template">ההודעה</label>
          <textarea
            id="guard-template"
            ref={textRef}
            rows={4}
            maxLength={1000}
            value={draft.template}
            onChange={(e) => setDraft({ ...draft, template: e.target.value })}
          />
          <p className="muted small">לחיצה מוסיפה למקום הסמן:</p>
          <div className="placeholder-chips">
            {PLACEHOLDERS.map((p) => (
              <button key={p.key} type="button" className="chip" title={p.meaning} onClick={() => insert(p.key)}>
                {p.key}
              </button>
            ))}
          </div>
          <p className="muted small guard-preview">
            לדוגמה: {fillTemplate(draft.template, { name: 'ישראלי', night: reminderNight(), slot: 1 })}
          </p>
        </>
      )}
      <div className="guard-actions">
        <button className="primary" disabled={busy || !changed || (draft.enabled && !draft.send_time)} onClick={save}>
          שמירה
        </button>
        {onOpen && (
          <button type="button" onClick={onOpen}>
            פתיחת המסך עכשיו
          </button>
        )}
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
