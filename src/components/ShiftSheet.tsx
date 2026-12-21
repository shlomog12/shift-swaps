import { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../lib/focusTrap';
import { useIsRegistered } from '../lib/registered';
import { api } from '../lib/api';
import { SLOT_NAME, formatDate, formatDateTime, hasStarted, nightLabel, slotTime } from '../lib/dates';
import { useAction, useMe, usePhoneOf, useQuery, useRefresh } from '../lib/hooks';
import { loadShift, loadShiftOffers, loadShiftRequests } from '../lib/queries';
import type { ShiftKey, SwapOffer } from '../lib/types';
import { googleCalendarUrl } from '../lib/calendar';
import { appLink } from '../lib/share';
import { useFeedback, type AskOptions, type ConfirmOptions } from './Feedback';
import { CalendarIcon } from './Icons';
import { HebrewLine } from './HolidayTag';
import { NoteLine } from './NoteLine';
import { PriceTag, SwapRequestDialog, usePayPrompt } from './PaidSwap';
import { RosterNameField } from './RosterNameField';
import { checkName } from '../lib/rosterCheck';
import { usePushNudge } from './PushNudge';
import { SkeletonList } from './Skeleton';
import {
  IncomingRequest,
  REQUEST_STATUS,
  RequestForm,
  WhatsAppButton,
  giveText,
  offerDecisionText, offerTakenText,
  requestSentText,
  swapWantedText,
  volunteeredText,
} from './SwapRequests';

const NOTE_MAX = 300;

const OFFER_STATUS: Record<SwapOffer['status'], string> = {
  pending: 'ממתין לאישור',
  accepted: 'אושר',
  declined: 'לא אושר',
  cancelled: 'בוטל',
};

export function ShiftSheet({ target, onClose }: { target: ShiftKey; onClose: () => void }) {
  const me = useMe();
  const { night, slot } = target;
  const shift = useQuery(() => loadShift(night, slot), [night, slot]);
  const offers = useQuery(() => loadShiftOffers(night, slot), [night, slot]);
  const requests = useQuery(() => loadShiftRequests(night, slot), [night, slot]);
  const [asking, setAsking] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  useFocusTrap(sheetRef);
  const ownerRegistered = useIsRegistered(shift.data?.assignee);
  const { busy, error, run } = useAction();
  const { confirm, ask, toast, shareOffer } = useFeedback();
  const phoneOf = usePhoneOf();
  const nudgePush = usePushNudge();
  const payPrompt = usePayPrompt();

  // Escape closes the sheet (an open confirmation dialog handles Escape itself first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const s = shift.data;
  const started = hasStarted(night, slot);
  const mine = s ? me.isMine(s.assignee) : false;
  const isAdmin = me.profile.is_admin;
  // A system admin has no roster name, so cannot take or swap shifts as a guard (only assign them).
  const named = Boolean(me.profile.display_name);
  const pending = (offers.data ?? []).filter((o) => o.status === 'pending');
  const myOffer = pending.find((o) => me.ownsRecord(o.volunteer_id, o.volunteer));
  const canDecide = mine || isAdmin;
  const pendingRequests = (requests.data ?? []).filter((r) => r.status === 'pending' && r.owner === s?.assignee);
  const myRequest = pendingRequests.find((r) => me.ownsRecord(r.requester_id, r.requester));
  // Decided offers and requests, newest first, as one history of the shift.
  const history = [
    ...(offers.data ?? [])
      .filter((o) => o.status !== 'pending')
      .map((o) => ({
        key: `o${o.id}`,
        at: o.decided_at ?? o.created_at,
        text: `התנדבות של ${o.volunteer} במקום ${o.requester}: ${OFFER_STATUS[o.status]}`,
      })),
    ...(requests.data ?? [])
      .filter((r) => r.status !== 'pending')
      .map((r) => ({
        key: `r${r.id}`,
        at: r.decided_at ?? r.created_at,
        text: `הצעת החלפה של ${r.requester} ל${r.owner} (${giveText(r)}): ${REQUEST_STATUS[r.status]}`,
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  /** Runs an action, then shows `done`, optionally closes the sheet and runs `then`. */
  function act(action: () => Promise<unknown>, done: string, closeAfter = true, then?: () => void) {
    run(action, () => {
      toast(done);
      if (closeAfter) onClose();
      then?.();
    });
  }

  async function confirmThen(
    options: ConfirmOptions,
    action: () => Promise<unknown>,
    done: string,
    closeAfter = true,
    then?: () => void,
  ) {
    if (await confirm(options)) act(action, done, closeAfter, then);
  }

  /** Like confirmThen, with an optional note field in the dialog that is passed to the action. */
  async function askThen(
    options: AskOptions,
    action: (note: string) => Promise<unknown>,
    done: string,
    closeAfter = true,
    then?: (note: string) => void,
  ) {
    const note = await ask({ maxLength: NOTE_MAX, ...options });
    if (note !== null) act(() => action(note), done, closeAfter, then && (() => then(note)));
  }

  // The owner (or an admin) has volunteers or offers to answer: show them before everything else.
  const decideFirst = canDecide && !started && (pending.length > 0 || pendingRequests.length > 0);

  const when = `${formatDate(night)}, ${slotTime(night, slot)}`;

  /** Offers to the owner and volunteers, with accept / decline. */
  function renderDecisions() {
    if (!s) return null;
    return (
      <>
  {canDecide && !started && pendingRequests.length > 0 && (
                <section>
                  <h3>הצעות החלפה{mine ? ' אליך' : ''}</h3>
                  <ul className="offers">
                    {pendingRequests.map((r) => (
                      <IncomingRequest key={r.id} request={r} />
                    ))}
                  </ul>
                </section>
              )}

              {s.swap_requested && (
                <section>
                  <h3>מתנדבים</h3>
                  {pending.length === 0 && <p className="muted">עדיין אין מתנדבים. הבקשה מופיעה בלוח החילופים.</p>}
                  <ul className="offers">
                    {pending.map((o) => (
                      <li key={o.id}>
                        <span>
                          <strong>{o.volunteer}</strong>
                          <span className="muted small"> · {formatDateTime(o.created_at)}</span>
                          {o.note && <NoteLine note={o.note} className="small" />}
                        </span>
                        {canDecide && !started && (
                          <span className="row">
                            <button
                              className="primary small"
                              disabled={busy}
                              onClick={() =>
                                confirmThen(
                                  {
                                    title: `למסור את המשמרת ל${o.volunteer}?`,
                                    message: (
                                      <>
                                        <p>{when}</p>
                                        <p className="muted">
                                          המשמרת תעבור ל{o.volunteer}, ושאר ההתנדבויות יבוטלו.
                                        </p>
                                        {o.price ? (
                                          <p>
                                            <strong>
                                              סוכם ₪{o.price} מ{s.assignee} ל{o.volunteer}. התשלום ביניכם, למשל בפייבוקס.
                                            </strong>
                                          </p>
                                        ) : null}
                                      </>
                                    ),
                                    confirmLabel: 'מסירת המשמרת',
                                  },
                                  () => api.acceptOffer(o.id),
                                  `המשמרת נמסרה ל${o.volunteer}`,
                                  true,
                                  () => {
                                    const others = pending.filter((x) => x.id !== o.id);
                                    shareOffer({
                                      message: others.length
                                        ? `אפשר לעדכן את ${o.volunteer}, ולהודות לשאר המתנדבים שלא יחכו לאישור`
                                        : `אפשר לעדכן את ${o.volunteer} בוואטסאפ`,
                                      text: offerDecisionText(s, o.volunteer, true),
                                      label: `עדכון ל${o.volunteer}`,
                                      phone: phoneOf(o.volunteer),
                                      sticky: true,
                                      moreMessage: 'אפשר להודות לשאר המתנדבים, כדי שלא יחכו לאישור',
                                      more: others.map((x) => ({
                                        label: `תודה ל${x.volunteer}`,
                                        text: offerTakenText(s, x.volunteer),
                                        phone: phoneOf(x.volunteer),
                                      })),
                                    });
                                    if (o.price && mine) payPrompt(o.volunteer, o.price);
                                  },
                                )
                              }
                            >
                              אישור
                            </button>
                            <button
                              className="small"
                              disabled={busy}
                              onClick={() =>
                                confirmThen(
                                  { title: `לדחות את ההתנדבות של ${o.volunteer}?`, confirmLabel: 'דחייה', danger: true },
                                  () => api.declineOffer(o.id),
                                  'ההתנדבות נדחתה',
                                  false,
                                  () =>
                                    shareOffer({
                                      message: `אפשר לעדכן את ${o.volunteer} בוואטסאפ`,
                                      text: offerDecisionText(s, o.volunteer, false),
                                      label: `עדכון ל${o.volunteer}`,
                                      phone: phoneOf(o.volunteer),
                                      sticky: true,
                                    }),
                                )
                              }
                            >
                              דחייה
                            </button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
      </>
    );
  }
  const decisions = renderDecisions();

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shift-sheet-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <div>
            <h2 id="shift-sheet-title">
              {formatDate(night)} · משמרת {SLOT_NAME[slot]}
            </h2>
            <p className="muted">
              {nightLabel(night)} · {slotTime(night, slot)}
            </p>
            <HebrewLine night={night} />
          </div>
          <button className="icon" aria-label="סגירה" onClick={onClose}>
            ✕
          </button>
        </header>

        {shift.loading && !s && <SkeletonList rows={3} />}
        {shift.error && <p className="error">{shift.error}</p>}
        {!shift.loading && !s && !shift.error && <p>המשמרת לא קיימת (אולי נמחקה).</p>}

        {s && (
          <>
            <div className="sheet-status">
              <span className="big-name">{s.assignee ?? 'פנוי'}</span>
              {mine && <span className="tag mine">שלך</span>}
              {s.swap_requested && <span className="tag swap">בקשת חילוף פתוחה</span>}
              {s.swap_requested && <PriceTag price={s.swap_price} />}
              {started && <span className="tag">עברה</span>}
            </div>
            {s.assignee && (
              <button className="link small person-link" onClick={() => me.openPerson(s.assignee!)}>
                {mine ? 'כל המשמרות שלי' : `כל המשמרות של ${s.assignee}`}
              </button>
            )}
            {s.swap_requested && s.swap_note && <NoteLine note={s.swap_note} />}
            {!mine && s.assignee && !started && ownerRegistered === false && (
              <p className="muted small">
                {s.assignee} עוד לא באפליקציה, ולכן התנדבויות והצעות למשמרת הזאת יאושרו כרגע רק על ידי מנהל.
              </p>
            )}

            {/* What the owner came for (approving a volunteer or an offer) comes first. */}
            {decideFirst && <div className="decide-first">{decisions}</div>}

            <div className="actions">
              {!started && !s.assignee && named && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    confirmThen(
                      { title: 'לקחת את המשמרת?', message: when, confirmLabel: 'כן, המשמרת שלי' },
                      () => api.takeShift(night, slot),
                      'המשמרת נרשמה על שמך',
                    )
                  }
                >
                  לקחת את המשמרת
                </button>
              )}

              {!started && s.assignee && canDecide && !s.swap_requested && (
                <button
                  className="warn"
                  disabled={busy}
                  onClick={() => setPublishing(true)}
                >
                  {mine ? 'פרסום בקשת חילוף' : `פרסום בקשת חילוף בשם ${s.assignee}`}
                </button>
              )}

              {!started && s.swap_requested && !mine && !myOffer && named && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    askThen(
                      {
                        title: `להתנדב לקחת את המשמרת של ${s.assignee}?`,
                        placeholder: `הערה ל${s.assignee} (לא חובה)`,
                        message: (
                          <>
                            <p>{when}</p>
                            <p className="muted">המשמרת תעבור אליך רק אחרי אישור של {s.assignee}.</p>
                            {s.swap_price ? (
                              <p>
                                <strong>על החילוף הזה משולם ₪{s.swap_price}</strong>, מ{s.assignee} אליך, אחרי האישור.
                              </p>
                            ) : null}
                            {ownerRegistered === false && (
                              <p className="warning-note small">
                                {s.assignee} עוד לא באפליקציה, ולכן כרגע רק מנהל יכול לאשר. אחרי ההתנדבות אפשר לשלוח
                                הודעה עם הזמנה להצטרף.
                              </p>
                            )}
                          </>
                        ),
                        confirmLabel: 'התנדבות',
                      },
                      (note) => api.offerSwap(night, slot, note),
                      'ההתנדבות נשלחה',
                      true,
                      async (note) => {
                        nudgePush(`כש${s.assignee} יענה להתנדבות`);
                        // Without phone notifications the owner hears of it only on opening the app: say so,
                        // and keep the WhatsApp offer up until the volunteer sends or closes it.
                        const notified = ownerRegistered === false ? false : await api.nameGetsPush(s.assignee!);
                        shareOffer({
                          message:
                            ownerRegistered === false
                              ? `${s.assignee} עוד לא באפליקציה ולא יידע שהתנדבת, ולכן כרגע רק מנהל יכול לאשר. כדאי לשלוח הודעה עם הזמנה להצטרף`
                              : notified === false
                                ? `ל${s.assignee} אין התראות באפליקציה, ולכן הוא לא יידע שהתנדבת עד שייכנס. כדאי לשלוח הודעה עם קישור לאישור`
                                : `אפשר לשלוח ל${s.assignee} הודעה בוואטסאפ עם קישור לאישור`,
                          text: volunteeredText(s, note, ownerRegistered !== false),
                          label: `הודעה ל${s.assignee}`,
                          phone: phoneOf(s.assignee),
                          urgent: notified === false,
                          sticky: true,
                        });
                      },
                    )
                  }
                >
                  התנדבות לקחת את המשמרת
                </button>
              )}

              {/* A direct swap offer. With an open request, volunteering already covers "nothing in return". */}
              {!started && s.assignee && !mine && !myRequest && !asking && named && (
                <button
                  className={s.swap_requested ? 'link' : undefined}
                  disabled={busy}
                  onClick={() => setAsking(true)}
                >
                  {s.swap_requested ? 'או: להציע משמרת שלי בתמורה' : `הצעת החלפה ל${s.assignee}`}
                </button>
              )}

              {myOffer && (
                <button
                  disabled={busy}
                  onClick={() =>
                    confirmThen(
                      { title: 'לבטל את ההתנדבות?', confirmLabel: 'ביטול ההתנדבות', cancelLabel: 'השארה', danger: true },
                      () => api.withdrawOffer(myOffer.id),
                      'ההתנדבות בוטלה',
                    )
                  }
                >
                  ביטול ההתנדבות שלי
                </button>
              )}

              {/* Sharing comes after the main actions. */}
              {mine && !started && (
                <a
                  className="button calendar"
                  href={googleCalendarUrl(night, slot, appLink())}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <CalendarIcon size={18} /> הוספה ליומן גוגל
                </a>
              )}
              {!started && s.swap_requested && (
                <WhatsAppButton text={swapWantedText(s, mine)} label="שיתוף הבקשה בוואטסאפ" />
              )}
              {myOffer && !started && (
                <WhatsAppButton
                  text={volunteeredText(s, myOffer.note, ownerRegistered !== false)}
                  label={`הודעה ל${s.assignee} על ההתנדבות`}
                  to={s.assignee}
                />
              )}
              {/* Cancelling the request is set apart, after everything else. */}
              {s.swap_requested && canDecide && (
                <button
                  className="link danger"
                  disabled={busy}
                  onClick={() =>
                    confirmThen(
                      {
                        title: 'לבטל את בקשת החילוף?',
                        message: pending.length > 0 ? 'ההתנדבויות שהתקבלו יבוטלו.' : undefined,
                        confirmLabel: 'ביטול הבקשה',
                        cancelLabel: 'השארת הבקשה',
                        danger: true,
                      },
                      () => api.cancelSwapRequest(night, slot),
                      'בקשת החילוף בוטלה',
                    )
                  }
                >
                  ביטול בקשת החילוף
                </button>
              )}

            </div>

            {asking && !myRequest && s.assignee && (
              <RequestForm
                target={target}
                owner={s.assignee}
                allowNothing={!s.swap_requested}
                onDone={() => setAsking(false)}
              />
            )}

            {myRequest && (
              <section className="my-request">
                <p>
                  שלחת ל{s.assignee} הצעת החלפה ({giveText(myRequest)}). {REQUEST_STATUS.pending}.
                </p>
                <div className="row wrap">
                  <button
                    disabled={busy}
                    onClick={() =>
                      confirmThen(
                        { title: 'לבטל את ההצעה?', confirmLabel: 'ביטול ההצעה', cancelLabel: 'השארה', danger: true },
                        () => api.withdrawSwapRequest(myRequest.id),
                        'ההצעה בוטלה',
                        false,
                      )
                    }
                  >
                    ביטול ההצעה
                  </button>
                  <WhatsAppButton text={requestSentText(myRequest, ownerRegistered !== false)} label={`הודעה ל${s.assignee}`} to={s.assignee} />
                </div>
              </section>
            )}

            {!decideFirst && decisions}

            {history.length > 0 && (
              <details>
                <summary className="muted small">היסטוריית המשמרת ({history.length})</summary>
                <ul className="offers past-offers">
                  {history.map((h) => (
                    <li key={h.key} className="small">
                      {h.text} <span className="muted">· {formatDateTime(h.at)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {isAdmin && <AdminAssign key={s.assignee ?? ''} night={night} slot={slot} current={s.assignee} planned={s.planned_assignee} />}
          </>
        )}

        {error && <p className="error">{error}</p>}
      </div>
      {publishing && s && (
        <SwapRequestDialog
          title={mine ? 'לפרסם בקשת חילוף?' : `לפרסם בקשת חילוף בשם ${s.assignee}?`}
          message={
            <>
              <p>{when}</p>
              <p className="muted">
                הבקשה תופיע בלוח החילופים וכל אחד יוכל להתנדב. המשמרת נשארת {mine ? 'שלך' : `של ${s.assignee}`} עד
                שמתנדב יאושר.
              </p>
            </>
          }
          withPrice={'swap_price' in s}
          onClose={() => setPublishing(false)}
          onSubmit={(note, price) => {
            setPublishing(false);
            act(
              () => api.requestSwap(night, slot, note, price),
              price ? `הבקשה פורסמה בלוח החילופים, עם תשלום של ₪${price}` : 'הבקשה פורסמה בלוח החילופים',
              true,
              () => nudgePush('כשיש מתנדבים למשמרת'),
            );
          }}
        />
      )}
    </div>
  );
}

function AdminAssign({
  night,
  slot,
  current,
  planned,
}: ShiftKey & { current: string | null; planned: string | null | undefined }) {
  const [name, setName] = useState(current ?? '');
  // An admin's change is a one-off unless this is ticked: then the original roster changes too.
  const [updatePlan, setUpdatePlan] = useState(false);
  const names = useQuery(api.rosterNames, []);
  const { busy, error, run } = useAction();
  const { confirm, toast, toastUndo } = useFeedback();
  const { refresh } = useRefresh();
  // `planned` is undefined until the planned-roster migration is applied; then there is no checkbox.
  const hasPlan = planned !== undefined;
  // The current assignee differs from the original roster: show what the original says.
  const differs = hasPlan && (planned ?? '').toLowerCase() !== (current ?? '').toLowerCase();
  const roster = (names.data ?? []).map((n) => n.name);
  const check = checkName(name, roster);
  // A name that differs from a roster name only in spacing or case is saved as the roster's spelling.
  const target = check.status === 'known' ? check.name : name.trim() || null;
  const changes = target !== current || (updatePlan && hasPlan && target !== (planned ?? null));

  function save(to: string | null) {
    const plan = hasPlan && updatePlan;
    const before = { assignee: current, planned: planned ?? null };
    run(
      () => api.adminSetAssignee(night, slot, to, plan),
      () =>
        toastUndo((to ? `המשמרת שובצה ל${to}` : 'המשמרת פונתה') + (plan ? ', גם בלוח המקורי' : ''), () =>
          undo(before, plan),
        ),
    );
  }

  /** Puts back who was on the shift (and in the original roster, when that changed too). */
  async function undo(before: { assignee: string | null; planned: string | null }, plan: boolean) {
    try {
      if (plan) {
        await api.adminSetAssignee(night, slot, before.planned, true);
        if ((before.assignee ?? '') !== (before.planned ?? '')) {
          await api.adminSetAssignee(night, slot, before.assignee, false);
        }
      } else {
        await api.adminSetAssignee(night, slot, before.assignee, false);
      }
      toast(before.assignee ? `השיבוץ הוחזר ל${before.assignee}` : 'המשמרת הוחזרה לפנויה');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      refresh();
    }
  }

  return (
    <section className="admin-box">
      <h3>עריכת מנהל</h3>
      {differs && (
        <p className="small plan-note">
          בלוח המקורי: <strong>{planned ?? 'פנוי'}</strong>
          {(planned ?? '') !== name.trim() && (
            <>
              {' '}
              <button type="button" className="link small" onClick={() => setName(planned ?? '')}>
                החזרה למקורי
              </button>
            </>
          )}
        </p>
      )}
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (check.status === 'new') {
            const ok = await confirm({
              title: `להוסיף את "${target}" כשם חדש?`,
              message: (
                <>
                  <p>השם לא מופיע ברשימה, ולכן ייווצר שם חדש בלוח.</p>
                  {check.suggestion && <p>יש ברשימה שם דומה: {check.suggestion}.</p>}
                </>
              ),
              confirmLabel: 'שם חדש',
              cancelLabel: 'חזרה לתיקון',
            });
            if (!ok) return;
          }
          save(target);
        }}
      >
        <RosterNameField
          value={name}
          onChange={setName}
          roster={roster}
          listId="roster-names"
          placeholder="שם (ריק = פנוי)"
          label="שיבוץ למשמרת"
          newNote="שם שלא ברשימה: ייווצר שם חדש"
        />
        <datalist id="roster-names">
          {(names.data ?? []).map((n) => (
            <option key={n.name} value={n.name} />
          ))}
        </datalist>
        <button className="primary" disabled={busy || !changes}>
          שמירה
        </button>
      </form>
      {hasPlan && (
        <label className="toggle-row small">
          <input type="checkbox" checked={updatePlan} onChange={(e) => setUpdatePlan(e.target.checked)} />
          <span>להחליף גם בלוח המקורי</span>
        </label>
      )}
      {current && (
        <button
          className="link danger"
          disabled={busy}
          onClick={async () => {
            const ok = await confirm({
              title: 'לפנות את המשמרת?',
              message: `המשמרת של ${current} תסומן כפנויה${hasPlan && updatePlan ? ', גם בלוח המקורי' : ''}.`,
              confirmLabel: 'פינוי',
              danger: true,
            });
            if (ok) save(null);
          }}
        >
          פינוי המשמרת
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
