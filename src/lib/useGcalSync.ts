import { useEffect, useSyncExternalStore } from 'react';
import { notEnded, requestToken, shiftEvent, syncEnabled, syncShifts, validToken } from './gcalSync';
import { appLink } from './share';
import type { Shift } from './types';

export type SyncStatus =
  | { state: 'off' }
  | { state: 'working' }
  | { state: 'synced'; at: number; changes: number }
  /** Turned on, but Google needs a tap (not signed in to Google in this browser, or access withdrawn). */
  | { state: 'needs-login' }
  | { state: 'error'; message: string };

let status: SyncStatus = syncEnabled() ? { state: 'working' } : { state: 'off' };
const listeners = new Set<() => void>();

export function setSyncStatus(next: SyncStatus) {
  status = next;
  listeners.forEach((fn) => fn());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => status,
  );
}

/** What the app knows right now: my shifts, and whether syncing is allowed (not while acting for someone). */
let current: { shifts?: Shift[]; isMine: (name: string | null) => boolean; active: boolean } = {
  isMine: () => false,
  active: false,
};
let lastSignature = '';
let running: Promise<void> | null = null;
let again = false;

/** Brings Google Calendar in line with my upcoming shifts. `force` syncs even when nothing seems changed. */
export async function syncNow(force = true): Promise<void> {
  if (running) {
    again = true; // one more run after this one, with the newest data
    return running;
  }
  running = (async () => {
    try {
      await runOnce(force);
    } finally {
      running = null;
      if (again) {
        again = false;
        void syncNow(false);
      }
    }
  })();
  return running;
}

async function runOnce(force: boolean) {
  const { shifts, isMine, active } = current;
  if (!active || !syncEnabled() || !shifts) return;
  // Every shift of mine that has not ended (one in progress stays in the calendar).
  const events = shifts.filter((s) => isMine(s.assignee)).map((s) => shiftEvent(s, appLink())).filter((e) => notEnded(e));
  const signature = JSON.stringify(events.map((e) => [e.key, e.summary]));
  if (!force && signature === lastSignature && status.state === 'synced') return;
  setSyncStatus({ state: 'working' });
  try {
    const token = validToken() ?? (await requestToken(false));
    const result = await syncShifts(token, events);
    lastSignature = signature;
    setSyncStatus({ state: 'synced', at: Date.now(), changes: result.added + result.changed + result.removed });
  } catch (e) {
    const message = (e as Error).message;
    setSyncStatus(message === 'silent' || message === 'expired' ? { state: 'needs-login' } : { state: 'error', message });
  }
}

/**
 * Keeps Google Calendar in step with my upcoming shifts while the app is open: when it opens (signing in to
 * Google silently) and whenever my shifts change, after a short pause. Not while an admin acts for someone.
 */
export function useGcalSync(shifts: Shift[] | undefined, isMine: (name: string | null) => boolean, active: boolean) {
  current = { shifts, isMine, active };

  useEffect(() => {
    if (!active || !shifts || !syncEnabled()) return;
    const timer = window.setTimeout(() => void syncNow(false), 800);
    return () => window.clearTimeout(timer);
  }, [shifts, active]);
}

const SERVER_SYNC_KEY = 'gcal-server-sync-at';
const SERVER_SYNC_EVERY = 15 * 60_000;

/**
 * With the server sync connected: asks the server to sync my calendar when the app opens (at most every 15
 * minutes), so an event deleted or changed in the calendar comes back without waiting for a shift change.
 * Not while an admin acts for someone else; silent on any failure (the daily sync is the safety net).
 */
export function useServerGcalOnOpen(
  active: boolean,
  status: () => Promise<{ connected: boolean } | null>,
  sync: () => Promise<unknown>,
) {
  useEffect(() => {
    if (!active) return;
    const last = Number(localStorage.getItem(SERVER_SYNC_KEY) ?? 0);
    if (Date.now() - last < SERVER_SYNC_EVERY) return;
    let cancelled = false;
    status()
      .then((s) => {
        if (cancelled || !s?.connected) return;
        localStorage.setItem(SERVER_SYNC_KEY, String(Date.now()));
        return sync();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Once per app open (and when acting for someone ends).
  }, [active]);
}
