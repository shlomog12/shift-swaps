import { useState } from 'react';
import { addMonths } from '../lib/continuation';
import { addDays, formatDate, hasStarted, israelToday, nightShortLabel, slotTime } from '../lib/dates';
import { useAction, useMe, useQuery, useRoster } from '../lib/hooks';
import { api } from '../lib/api';
import { loadMyOffers, loadSentRequests } from '../lib/queries';
import { myShiftsText } from '../lib/rosterText';
import type { Shift, SwapOffer, SwapRequest } from '../lib/types';
import { ShiftListItem } from './Board';
import { useFeedback } from './Feedback';
import { DecisionsCard } from './Summary';
import { ShareMenuButton } from './ShareDialog';
import { REQUEST_STATUS, giveText, shiftText } from './SwapRequests';
import { SkeletonList } from './Skeleton';

const STATUS_TEXT: Record<SwapOffer['status'], string> = {
  pending: 'ממתין לאישור',
  accepted: 'אושר – המשמרת שלך',
  declined: 'לא אושר',
  cancelled: 'בוטל',
};

export function MyShifts() {
  const me = useMe();
  const shifts = useRoster().upcoming;
  // Loaded by account and kept to this name (while acting for a name with no account, the admin's account
  // also holds the admin's own).
  const offersQuery = useQuery(() => loadMyOffers(me.ownId), [me.ownId]);
  const sentQuery = useQuery(() => loadSentRequests(me.ownId), [me.ownId]);
  const offers = { ...offersQuery, data: offersQuery.data?.filter((o) => me.ownsRecord(o.volunteer_id, o.volunteer)) };
  const sent = { ...sentQuery, data: sentQuery.data?.filter((r) => me.ownsRecord(r.requester_id, r.requester)) };
  const { busy, error, run } = useAction();
  const { confirm, toast } = useFeedback();

  const mine = (shifts.data ?? []).filter((s) => me.isMine(s.assignee) && !hasStarted(s.night, s.slot));
  // The coming month; the rest behind "show more".
  const [showAll, setShowAll] = useState(false);
  const monthEnd = addMonths(israelToday(), 1);
  const shown = showAll ? mine : mine.filter((s) => s.night <= monthEnd);
  const hiddenCount = mine.length - shown.length;

  const waitingOffers = (offers.data ?? []).filter((o) => o.status === 'pending');
  const doneOffers = (offers.data ?? []).filter((o) => o.status !== 'pending');
  const waitingSent = (sent.data ?? []).filter((r) => r.status === 'pending');
  const doneSent = (sent.data ?? []).filter((r) => r.status !== 'pending');

  function offerRow(o: SwapOffer) {
    return (
      <li key={`o${o.id}`}>
        <button className="list-item" onClick={() => me.openShift(o.night, o.slot)}>
          <span className="list-main">
            <strong>
              {formatDate(o.night)} · {slotTime(o.night, o.slot)}
            </strong>
            <span className="muted small">
              {nightShortLabel(o.night)} · התנדבות במקום {o.requester}
            </span>
          </span>
          <span className={`list-side status-${o.status}`}>{STATUS_TEXT[o.status]}</span>
        </button>
      </li>
    );
  }

  function requestRow(r: SwapRequest) {
    return (
      <li key={`r${r.id}`}>
        <button className="list-item" onClick={() => me.openShift(r.night, r.slot)}>
          <span className="list-main">
            <strong>{shiftText(r.night, r.slot)}</strong>
            <span className="muted small">
              הצעה ל{r.owner} · {giveText(r)}
            </span>
          </span>
          <span className={`list-side status-${r.status}`}>{REQUEST_STATUS[r.status]}</span>
        </button>
        {r.status === 'pending' && (
          <button className="link small" disabled={busy} onClick={() => withdraw(r.id)}>
            ביטול ההצעה
          </button>
        )}
      </li>
    );
  }

  async function withdraw(requestId: number) {
    const ok = await confirm({ title: 'לבטל את ההצעה?', confirmLabel: 'ביטול ההצעה', cancelLabel: 'השארה', danger: true });
    if (ok) run(() => api.withdrawSwapRequest(requestId), () => toast('ההצעה בוטלה'));
  }

  return (
    <div className="page">
      <DecisionsCard />
      <div className="section-head">
        <h2>המשמרות הקרובות שלי</h2>
        {mine.length > 0 && <MyShiftsShare shifts={mine} />}
      </div>
      {shifts.error && <p className="error">{shifts.error}</p>}
      {shifts.loading && !shifts.data && <SkeletonList rows={3} tall />}
      {shifts.data && mine.length === 0 && <p className="empty">אין לך משמרות קרובות.</p>}
      <ul className="list">
        {shown.map((s) => (
          <ShiftListItem key={`${s.night}/${s.slot}`} shift={s} hideName tag={s.swap_requested ? '⇄ בקשת חילוף פתוחה' : undefined} />
        ))}
      </ul>
      {hiddenCount > 0 && (
        <button className="link center" onClick={() => setShowAll(true)}>
          {hiddenCount === 1 ? 'הצגת עוד משמרת אחת' : `הצגת עוד ${hiddenCount} משמרות`}
        </button>
      )}

      {/* Still waiting for an answer: shown here. Everything already decided is folded away below. */}
      {waitingOffers.length + waitingSent.length > 0 && (
        <>
          <h2>ממתינות לתשובה</h2>
          <ul className="list">
            {waitingOffers.map(offerRow)}
            {waitingSent.map(requestRow)}
          </ul>
        </>
      )}

      {doneOffers.length + doneSent.length > 0 && (
        <details className="advanced past-activity">
          <summary>
            התנדבויות והצעות קודמות ({doneOffers.length + doneSent.length})
          </summary>
          {doneOffers.length > 0 && (
            <>
              <h3>התנדבויות</h3>
              <ul className="list">{doneOffers.map(offerRow)}</ul>
            </>
          )}
          {doneSent.length > 0 && (
            <>
              <h3>הצעות החלפה ששלחתי</h3>
              <ul className="list">{doneSent.map(requestRow)}</ul>
            </>
          )}
        </details>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Shares my own shifts as a personal message, e.g. with family, for the coming two weeks or month. */
function MyShiftsShare({ shifts }: { shifts: Shift[] }) {
  const today = israelToday();
  const within = (days: number) => shifts.filter((s) => s.night <= addDays(today, days));
  const twoWeeks = within(14);
  const month = within(31);
  const count = (n: number) => (n === 1 ? 'משמרת אחת' : `${n} משמרות`);

  return (
    <div className="my-share">
      <ShareMenuButton
        label="שיתוף המשמרות שלי"
        title="שיתוף המשמרות שלי בוואטסאפ"
        options={[
          {
            label: 'השבועיים הקרובים',
            detail: count(twoWeeks.length),
            text: myShiftsText('המשמרות שלי בשבועיים הקרובים:', twoWeeks),
          },
          { label: 'החודש הקרוב', detail: count(month.length), text: myShiftsText('המשמרות שלי בחודש הקרוב:', month) },
        ]}
      />
    </div>
  );
}
