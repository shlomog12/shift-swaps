/**
 * Instant sync of my shifts into my own Google Calendar, from the browser (the same approach as luach-il):
 * Google Identity Services gives a short-lived access token for the Calendar API, kept for this session only;
 * nothing is stored on the server. The app writes the events itself, so my own actions show at once, and
 * changes made by others while the app was closed show the moment the app opens (the token renews silently
 * while the user is signed into Google in this browser).
 *
 * Events go to a separate "שמירות" calendar the app creates in the user's account (the calendar.app.created
 * permission: the app cannot see or change anything else there).
 */
import { SLOT_HOURS, nightLabel } from './dates';
import type { Shift, Slot } from './types';

/**
 * The OAuth client of the app's own Google Cloud project ("Shift Swaps"). Public by design; its Authorized
 * JavaScript origins must include the app's origin, and the project needs the Calendar API and the
 * calendar.app.created scope on its consent screen. VITE_GOOGLE_CLIENT_ID overrides it.
 */
export const GOOGLE_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ||
  '268365983604-fp0smjppmcr4cupe8uaj6e7092k6ng20.apps.googleusercontent.com';
// Only calendars the app itself created: a separate "שמירות" calendar, nothing else in the user's account.
const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const CALENDARS = 'https://www.googleapis.com/calendar/v3/calendars';
const CALENDAR_NAME = 'שמירות';
const CALENDAR_KEY = 'gcal-sync-calendar';
const APP_TAG = 'shift-swaps';

const ON_KEY = 'gcal-sync';
const TOKEN_KEY = 'gcal-sync-token';
const EXPIRY_KEY = 'gcal-sync-expiry';

/** Whether the user turned the sync on (in this browser). */
export function syncEnabled(): boolean {
  return localStorage.getItem(ON_KEY) === 'on';
}

export function validToken(): string | null {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const expiry = Number(sessionStorage.getItem(EXPIRY_KEY) ?? 0);
  return token && Date.now() < expiry - 60_000 ? token : null;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
}

interface TokenClient {
  requestAccessToken: (overrides?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: TokenResponse) => void;
            error_callback?: (err: unknown) => void;
          }) => TokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let gisLoading: Promise<void> | null = null;

/** Loads Google Identity Services once. */
export function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoading = null;
      reject(new Error('לא הצלחנו להתחבר לגוגל. כדאי לבדוק את החיבור לאינטרנט.'));
    };
    document.head.append(script);
  });
  return gisLoading;
}

/**
 * Gets an access token. `interactive` shows Google's consent popup (must run from a tap); otherwise it tries
 * silently and fails if the user is not signed into Google in this browser or has not agreed before.
 */
export async function requestToken(interactive: boolean): Promise<string> {
  const ready = validToken();
  if (ready) return ready;
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(interactive ? 'החיבור לגוגל לא אושר.' : 'silent'));
          return;
        }
        if (!(resp.scope ?? '').split(' ').includes(SCOPE)) {
          reject(new Error('צריך לאשר לאפליקציה ליצור את היומן שלה כדי לסנכרן.'));
          return;
        }
        sessionStorage.setItem(TOKEN_KEY, resp.access_token);
        sessionStorage.setItem(EXPIRY_KEY, String(Date.now() + (resp.expires_in ?? 3600) * 1000));
        resolve(resp.access_token);
      },
      error_callback: () => reject(new Error(interactive ? 'החלון של גוגל נסגר לפני האישור.' : 'silent')),
    });
    client.requestAccessToken({ prompt: interactive ? 'consent' : '' });
  });
}

export function setSyncEnabled(on: boolean) {
  localStorage.setItem(ON_KEY, on ? 'on' : 'off');
  if (!on) {
    const token = sessionStorage.getItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EXPIRY_KEY);
    if (token) window.google?.accounts?.oauth2.revoke(token);
  }
}

/** Whether the shift's event has not ended yet (Israel time). */
export function notEnded(e: ShiftEvent, now = new Date()): boolean {
  return e.end > israelLocal(now.toISOString());
}

/** What one shift looks like in the calendar. */
export interface ShiftEvent {
  key: string; // "2026-12-02_1"
  summary: string;
  description: string;
  start: string; // local date-time in Israel
  end: string;
}

const TIMES: Record<Slot, [string, string]> = { 1: ['00:00:00', '03:00:00'], 2: ['03:00:00', '06:00:00'] };
const clean = (s: string) => s.replace(/[⁠⁦⁩]/g, '');

export function shiftEvent(shift: Shift, link: string): ShiftEvent {
  const [from, to] = TIMES[shift.slot];
  return {
    key: `${shift.night}_${shift.slot}`,
    summary: `שמירה ${clean(SLOT_HOURS[shift.slot])}${shift.swap_requested ? ' · בקשת חילוף' : ''}`,
    description:
      `${nightLabel(shift.night)}.${shift.swap_requested ? '\nיש בקשת חילוף פתוחה על המשמרת.' : ''}\n` +
      `לחילופים ולפרטים: ${link}\n\n` +
      'האירוע מתעדכן מאפליקציית המשמרות. שינוי או מחיקה כאן לא משנים את המשמרת, והאפליקציה תחזיר את האירוע כמו שהוא.',
    start: `${shift.night}T${from}`,
    end: `${shift.night}T${to}`,
  };
}

interface GEvent {
  id: string;
  summary?: string;
  description?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
}

/** The changes that bring the calendar to `wanted`: what to add, change and remove. */
export function planSync(existing: { id: string; key: string; summary: string; description: string; start: string; end: string }[], wanted: ShiftEvent[]) {
  const byKey = new Map(existing.map((e) => [e.key, e]));
  const wantedKeys = new Set(wanted.map((w) => w.key));
  const add = wanted.filter((w) => !byKey.has(w.key));
  const change = wanted
    .filter((w) => byKey.has(w.key))
    .map((w) => ({ id: byKey.get(w.key)!.id, event: w, old: byKey.get(w.key)! }))
    // Anything edited in the calendar (text or time) is put back to what the app says.
    .filter(
      ({ event, old }) =>
        event.summary !== old.summary || event.description !== old.description || event.start !== old.start || event.end !== old.end,
    )
    .map(({ id, event }) => ({ id, event }));
  const remove = existing.filter((e) => !wantedKeys.has(e.key)).map((e) => e.id);
  return { add, change, remove };
}

async function call(token: string, url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (res.status === 401) {
    sessionStorage.removeItem(TOKEN_KEY);
    throw new Error('expired');
  }
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Google Calendar: ${res.status}`);
  return res;
}

const body = (e: ShiftEvent) =>
  JSON.stringify({
    summary: e.summary,
    description: e.description,
    start: { dateTime: e.start, timeZone: 'Asia/Jerusalem' },
    end: { dateTime: e.end, timeZone: 'Asia/Jerusalem' },
    extendedProperties: { private: { app: APP_TAG, shift: e.key } },
    reminders: { useDefault: true },
  });

/**
 * Makes the calendar hold exactly my shifts that have not ended: adds new ones, restores edited ones (e.g. a
 * swap request opened or closed, or an event changed by hand) and removes ones that are no longer mine.
 * Past events stay.
 */
/** My "שמירות" calendar: the one made before (in this browser), or a new one when there is none or it was deleted. */
async function calendarId(token: string): Promise<string> {
  const known = localStorage.getItem(CALENDAR_KEY);
  if (known) {
    const res = await fetch(`${CALENDARS}/${encodeURIComponent(known)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return known;
    if (res.status === 401) throw new Error('expired');
  }
  const res = await call(token, CALENDARS, {
    method: 'POST',
    body: JSON.stringify({ summary: CALENDAR_NAME, timeZone: 'Asia/Jerusalem', description: 'משמרות השמירה שלך, מתעדכן מאפליקציית המשמרות.' }),
  });
  const made = (await res.json()) as { id: string };
  localStorage.setItem(CALENDAR_KEY, made.id);
  return made.id;
}

export async function syncShifts(token: string, mine: ShiftEvent[]): Promise<{ added: number; changed: number; removed: number }> {
  const API = `${CALENDARS}/${encodeURIComponent(await calendarId(token))}/events`;
  // Only events that have not ended: past shifts stay in the calendar as they were.
  const params = new URLSearchParams({
    privateExtendedProperty: `app=${APP_TAG}`,
    timeMin: new Date().toISOString(),
    singleEvents: 'true',
    maxResults: '2500',
    showDeleted: 'false',
  });
  const list = (await (await call(token, `${API}?${params}`)).json()) as { items?: GEvent[] };
  const existing = (list.items ?? [])
    .filter((e) => e.extendedProperties?.private?.shift)
    .map((e) => ({
      id: e.id,
      key: e.extendedProperties!.private!.shift,
      summary: e.summary ?? '',
      description: e.description ?? '',
      start: israelLocal(e.start?.dateTime),
      end: israelLocal(e.end?.dateTime),
    }));
  const { add, change, remove } = planSync(existing, mine);
  for (const e of add) await call(token, API, { method: 'POST', body: body(e) });
  for (const { id, event } of change) await call(token, `${API}/${encodeURIComponent(id)}`, { method: 'PUT', body: body(event) });
  for (const id of remove) await call(token, `${API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  return { added: add.length, changed: change.length, removed: remove.length };
}

/** Deletes the "שמירות" calendar the app made (when turning the sync off and removing the shifts). */
export async function removeAll(token: string): Promise<number> {
  const id = localStorage.getItem(CALENDAR_KEY);
  if (!id) return 0;
  await call(token, `${CALENDARS}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  localStorage.removeItem(CALENDAR_KEY);
  return 1;
}

const ISRAEL = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** A Google date-time (any offset) as Israel wall time, "2026-12-02T03:00:00"; empty for an all-day event. */
export function israelLocal(dateTime: string | undefined): string {
  if (!dateTime) return '';
  const at = new Date(dateTime);
  return Number.isNaN(at.getTime()) ? '' : ISRAEL.format(at).replace(' ', 'T');
}

// ---- Server sync (the gcal edge function): works also while the app is closed ----

interface CodeClient {
  requestCode: () => void;
}

/**
 * Asks Google for a one-time code (popup; must run from a tap) and hands it to the server, which keeps a
 * long-lived permission and syncs from then on. Returns 'retry' when Google gave no long-lived permission
 * (access granted earlier without one): the server withdrew it, so one more tap asks again.
 */
export async function connectServer(callFunction: (body: object) => Promise<{ ok?: boolean; error?: string }>): Promise<'ok' | 'retry'> {
  await loadGis();
  const oauth2 = window.google!.accounts.oauth2 as unknown as {
    initCodeClient: (config: {
      client_id: string;
      scope: string;
      ux_mode: 'popup';
      callback: (resp: { code?: string; error?: string }) => void;
      error_callback?: (err: unknown) => void;
    }) => CodeClient;
  };
  const code = await new Promise<string>((resolve, reject) => {
    oauth2
      .initCodeClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: SCOPE,
        ux_mode: 'popup',
        callback: (resp) => (resp.code ? resolve(resp.code) : reject(new Error('החיבור לגוגל לא אושר.'))),
        error_callback: () => reject(new Error('החלון של גוגל נסגר לפני האישור.')),
      })
      .requestCode();
  });
  const result = await callFunction({ action: 'connect', code });
  if (result.error === 'no_refresh_token') return 'retry';
  if (result.error === 'scope_missing') throw new Error('צריך לאשר בחלון של גוגל את ההרשאה ליומן של האפליקציה.');
  if (result.error === 'server_not_configured') throw new Error('הסנכרון בשרת עוד לא הוגדר (חסר GOOGLE_CLIENT_SECRET).');
  if (result.error) throw new Error(result.error);
  // The server syncs from now on; the browser sync would only duplicate its work.
  setSyncEnabled(false);
  return 'ok';
}
