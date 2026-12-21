import { useMemo } from 'react';
import { openShifts } from '../lib/fairness';
import { awaitingMyDecision, incomingForMe, nextShift } from '../lib/attention';
import { SLOT_HOURS, formatDate, hasStarted, nightLabel, nightShortLabel, startsInLabel } from '../lib/dates';
import { api } from '../lib/api';
import { useAction, useMe, usePhoneOf, useRoster } from '../lib/hooks';
import type { Shift, SwapOffer } from '../lib/types';
import { useFeedback } from './Feedback';
import { usePayPrompt } from './PaidSwap';
import { IncomingRequest, offerDecisionText } from './SwapRequests';

/** Swap requests on my shifts that have volunteers waiting for my answer. */
export function DecisionsCard() {
  const me = useMe();
  const { upcoming, pendingOffers, incoming } = useRoster();
  const decisions = useMemo(
    () => awaitingMyDecision(upcoming.data ?? [], pendingOffers.data ?? [], me.isMine),
    [upcoming.data, pendingOffers.data, me],
  );
  const requests = useMemo(
    () => incomingForMe(upcoming.data ?? [], incoming.data ?? [], me.isMine),
    [upcoming.data, incoming.data, me],
  );
  const total = decisions.length + requests.length;

  if (total === 0) return null;

  return (
    <section className="card attention-card">
      <h2>ממתין להחלטה שלך ({total})</h2>
      {requests.length > 0 && (
        <>
          <h3>הצעות החלפה אליך</h3>
          <ul className="offers">
            {requests.map((r) => (
              <IncomingRequest key={r.id} request={r} showShift />
            ))}
          </ul>
        </>
      )}
      {decisions.length > 0 && requests.length > 0 && <h3>מתנדבים לבקשות שלך</h3>}
      <ul className="list">
        {decisions.map(({ shift, volunteers }) => (
          <li key={`${shift.night}/${shift.slot}`} className="decision-row">
            <button className="list-item swap" onClick={() => me.openShift(shift.night, shift.slot)}>
              <span className="list-main">
                <strong>
                  {formatDate(shift.night)} · {SLOT_HOURS[shift.slot]}
                </strong>
                <span className="muted small">{nightShortLabel(shift.night)}</span>
                <span className="small">מתנדבים: {volunteers.join(', ')}</span>
              </span>
              <span className="list-side small nowrap">{volunteers.length === 1 ? 'פרטים ›' : 'בחירה ›'}</span>
            </button>
            {volunteers.length === 1 && (
              <QuickAccept shift={shift} offer={(pendingOffers.data ?? []).find((o) => sameKey(o, shift) && o.status === 'pending')} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

const sameKey = (a: { night: string; slot: number }, b: { night: string; slot: number }) =>
  a.night === b.night && a.slot === b.slot;

/** One volunteer: approve right here, with the same confirmation and follow-ups as in the shift sheet. */
function QuickAccept({ shift, offer }: { shift: Shift; offer: SwapOffer | undefined }) {
  const { busy, error, run } = useAction();
  const { confirm, toast, shareOffer } = useFeedback();
  const phoneOf = usePhoneOf();
  const payPrompt = usePayPrompt();
  if (!offer) return null;
  const o = offer;

  async function accept() {
    const ok = await confirm({
      title: `למסור את המשמרת ל${o.volunteer}?`,
      message: (
        <>
          <p>
            {formatDate(shift.night)} · {SLOT_HOURS[shift.slot]}
          </p>
          {o.price ? (
            <p>
              <strong>
                סוכם ₪{o.price} ל{o.volunteer}. התשלום ביניכם, למשל בפייבוקס.
              </strong>
            </p>
          ) : null}
        </>
      ),
      confirmLabel: 'מסירת המשמרת',
    });
    if (!ok) return;
    run(
      () => api.acceptOffer(o.id),
      () => {
        toast(`המשמרת נמסרה ל${o.volunteer}`);
        shareOffer({
          message: `אפשר לעדכן את ${o.volunteer} בוואטסאפ`,
          text: offerDecisionText(shift, o.volunteer, true),
          label: `עדכון ל${o.volunteer}`,
          phone: phoneOf(o.volunteer),
          sticky: true,
        });
        if (o.price) payPrompt(o.volunteer, o.price);
      },
    );
  }

  return (
    <div className="quick-accept">
      <button className="primary small" disabled={busy} onClick={accept}>
        אישור {o.volunteer}
      </button>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/** The signed-in user's next shift, at the top of the opening screen. */
export function NextShiftCard() {
  const me = useMe();
  const { upcoming } = useRoster();
  const shifts = upcoming.data;
  const next = useMemo(() => (shifts ? nextShift(shifts, me.isMine) : undefined), [shifts, me]);
  const named = Boolean(me.profile.display_name);
  const openCount = useMemo(
    () => openShifts(shifts ?? []).filter((s) => !hasStarted(s.night, s.slot)).length,
    [shifts],
  );

  if (!shifts || !named) return null;

  if (!next) {
    return (
      <section className="card next-shift empty-next">
        <span className="muted">אין לך משמרות קרובות.</span>
        {openCount > 0 && me.profile.is_admin && <span className="small">
            {openCount === 1 ? ' יש משמרת פנויה אחת' : ` יש ${openCount} משמרות פנויות`} בלשונית החילופים.
          </span>}
      </section>
    );
  }

  return (
    <button className="card next-shift" onClick={() => me.openShift(next.night, next.slot)}>
      <span className="next-label muted small">המשמרת הבאה שלך</span>
      <span className="next-when">{startsInLabel(next.night, next.slot)}</span>
      <span>
        {formatDate(next.night)} · {SLOT_HOURS[next.slot]}
      </span>
      <span className="muted small">{nightLabel(next.night)}</span>
      {next.swap_requested && <span className="tag swap">בקשת חילוף פתוחה</span>}
    </button>
  );
}
