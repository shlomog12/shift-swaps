import { useState } from 'react';
import { addDays, formatDateRange, israelToday, monthBounds, monthKey, monthTitle, shiftMonth } from '../lib/dates';
import { useQuery } from '../lib/hooks';
import { loadShifts } from '../lib/queries';
import { rosterText } from '../lib/rosterText';
import { appLink } from '../lib/share';
import { ShareDialog, type ShareOption } from './ShareDialog';
import { WhatsAppIcon } from './WhatsAppIcon';

/** Sharing the roster on WhatsApp, from the top bar on every screen: the coming week, this month or next. */
export function RosterShareButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="mode-toggle icon-only"
        aria-haspopup="dialog"
        aria-label='שיתוף השבצ"ק בוואטסאפ'
        title='שיתוף השבצ"ק'
        onClick={() => setOpen(true)}
      >
        <WhatsAppIcon />
      </button>
      {open && <RosterShareDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function RosterShareDialog({ onClose }: { onClose: () => void }) {
  const today = israelToday();
  const thisMonth = monthKey(today);
  const nextMonth = shiftMonth(thisMonth, 1);
  const shifts = useQuery(() => loadShifts(monthBounds(thisMonth).from, monthBounds(nextMonth).to), [thisMonth]);
  const all = shifts.data ?? [];
  const weekEnd = addDays(today, 6);

  const options: ShareOption[] = [];
  const week = all.filter((s) => s.night >= today && s.night <= weekEnd);
  if (week.length > 0) {
    options.push({
      label: 'השבוע הקרוב',
      detail: formatDateRange(today, weekEnd),
      text: rosterText(`שבצ"ק ${formatDateRange(today, weekEnd)}`, week, appLink()),
    });
  }
  for (const month of [thisMonth, nextMonth]) {
    const inMonth = all.filter((s) => monthKey(s.night) === month);
    if (inMonth.length > 0) {
      options.push({
        label: `כל ${monthTitle(month)}`,
        text: rosterText(`שבצ"ק ${monthTitle(month)}`, inMonth, appLink()),
      });
    }
  }

  return (
    <ShareDialog
      title='שיתוף השבצ"ק בוואטסאפ'
      options={options}
      onClose={onClose}
      note={shifts.loading && !shifts.data ? 'טוען…' : options.length === 0 ? 'אין עדיין משמרות לשתף.' : undefined}
    />
  );
}
