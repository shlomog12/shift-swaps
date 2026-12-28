import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatShortDate, slotTime, timeAgo } from '../lib/dates';
import { useFocusTrap } from '../lib/focusTrap';
import { useMe, useQuery, useRefresh } from '../lib/hooks';
import { reminderOfUrl } from '../lib/guardReminder';
import { isRosterEditNotice, ltrHours } from '../lib/rosterEdit';
import { shiftOfNotice } from '../lib/share';
import type { AppNotification } from '../lib/types';
import { BellIcon } from './Icons';
import { SkeletonList } from './Skeleton';

/** How many notices show at first (more when more are unread). */
const FIRST_SHOWN = 5;

/** "החילוף אושר – המשמרת שלך: 1.12.2026 00:00-03:00" → "החילוף אושר – המשמרת שלך" (the shift is shown apart). */
export function noticeHeadline(title: string): string {
  return title.replace(/[\s:]*\d{1,2}\.\d{1,2}\.\d{4}\s+\d\d:\d\d-\d\d:\d\d\s*$/, '').trim() || title;
}

/** The latest inbox entries; null before the inbox migration (the bell is then hidden). */
export function useInbox() {
  return useQuery(api.myNotifications, []);
}

/** The bell in the top bar, with the number of unread entries. */
export function InboxButton({ items, onOpen }: { items: AppNotification[]; onOpen: () => void }) {
  const unread = items.filter((n) => !n.read_at).length;
  return (
    <button
      className="mode-toggle icon-only inbox-button"
      onClick={onOpen}
      aria-label={unread > 0 ? `הודעות, ${unread} חדשות` : 'הודעות'}
      title="הודעות"
    >
      <BellIcon size={18} />
      {unread > 0 && (
        <b className="inbox-badge" aria-hidden="true">
          {unread > 9 ? '9+' : unread}
        </b>
      )}
    </button>
  );
}

/** The inbox: every notice the app sent, newest first. Opening it marks them read. */
export function InboxSheet({
  items,
  onClose,
  onOpenAdmin,
  onOpenReminder,
}: {
  items: AppNotification[] | undefined;
  onClose: () => void;
  /** For a notice about the admin tab (a new user waiting for approval). */
  onOpenAdmin?: () => void;
  /** Opens the WhatsApp reminder screen for a night (an admin's daily reminder notice). */
  onOpenReminder?: (night: string) => void;
}) {
  const me = useMe();
  const { refresh } = useRefresh();
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  const [showOlder, setShowOlder] = useState(false);
  // What was unread when the sheet opened stays marked as new until it closes.
  const fresh = useRef(new Set((items ?? []).filter((n) => !n.read_at).map((n) => n.id)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (fresh.current.size === 0) return;
    api.markNotificationsRead().then(refresh, () => undefined);
  }, [refresh]);

  // At first: the latest few (all the unread ones, if more). Older notices behind a link.
  const all = items ?? [];
  const firstCount = Math.max(FIRST_SHOWN, all.filter((n) => fresh.current.has(n.id)).length);
  const shown = showOlder ? all : all.slice(0, firstCount);
  const olderCount = all.length - shown.length;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inbox-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <div>
            <h2 id="inbox-title">הודעות</h2>
            <p className="muted small">
              לחיצה על הודעה פותחת את המשמרת{me.actingFor ? ` (הודעות של ${me.actingFor})` : ''}.
            </p>
          </div>
          <button className="icon" aria-label="סגירה" onClick={onClose}>
            ✕
          </button>
        </header>
        {!items && <SkeletonList rows={4} />}
        {items && items.length === 0 && <p className="empty">אין הודעות עדיין.</p>}
        <ul className="inbox-list">
          {shown.map((n) => {
            const shift = shiftOfNotice(n);
            const reminder = reminderOfUrl(n.url);
            const toAdmin = !shift && /[?&]tab=admin\b/.test(n.url ?? '')
              ? onOpenAdmin
              : reminder && onOpenReminder
                ? () => onOpenReminder(reminder)
                : undefined;
            // Two short lines: what happened, then which shift and when. The full text only without a shift, or
            // when the roster was edited: that can be about several shifts, gained and lost.
            const full = !shift || isRosterEditNotice(n.title);
            const content = (
              <>
                <span className="inbox-title">
                  {fresh.current.has(n.id) && <span className="inbox-dot" aria-label="חדש" />}
                  {shift ? noticeHeadline(n.title) : n.title}
                </span>
                {full && <span className="small">{ltrHours(n.body)}</span>}
                <span className="muted small">
                  {shift && !full && `${formatShortDate(shift.night)} · ${slotTime(shift.night, shift.slot)} · `}
                  {timeAgo(n.created_at)}
                </span>
              </>
            );
            return (
              <li key={n.id} className={fresh.current.has(n.id) ? 'unread' : undefined}>
                {shift ? (
                  <button
                    className="list-item inbox-item"
                    onClick={() => {
                      onClose();
                      me.openShift(shift.night, shift.slot);
                    }}
                  >
                    {content}
                  </button>
                ) : toAdmin ? (
                  <button className="list-item inbox-item" onClick={toAdmin}>
                    {content}
                  </button>
                ) : (
                  <div className="inbox-item">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
        {olderCount > 0 && (
          <button className="link inbox-older" onClick={() => setShowOlder(true)}>
            {olderCount === 1 ? 'הצגת הודעה קודמת אחת' : `הצגת ${olderCount} הודעות קודמות`}
          </button>
        )}
        {showOlder && all.length > 0 && <p className="muted small inbox-keep">הודעות נשמרות 60 יום.</p>}
      </div>
    </div>
  );
}
