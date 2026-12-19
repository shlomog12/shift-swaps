// Google Calendar sync from the server: keeps each connected user's upcoming shifts in a separate "שמירות"
// calendar the app creates in their Google account (the app can reach nothing else there), also while the app
// is closed. Deployed with --no-verify-jwt (the database trigger sends no login);
// the browser calls carry the user's session, which is checked here.
//
// - POST {action: 'connect', code}   (signed in) the one-time code from Google's popup: kept as a refresh
//                                      token in public.gcal_links (service role only), then a first sync.
// - POST {action: 'sync'}            (signed in) sync my calendar now.
// - POST {action: 'disconnect', removeEvents?} (signed in) optionally delete my "שמירות" calendar, revoke the
//                                      access at Google and forget the token.
// - POST {type: 'INSERT', record: {id}} (database trigger on public.gcal_outbox) sync that row's user. The row is
//                                      re-read and claimed, so a call from outside can only run a queued sync.
//
// Secrets: GOOGLE_CLIENT_SECRET (the "Shift Swaps" OAuth client's secret). Optional: GOOGLE_CLIENT_ID,
// APP_URL. The dashboard copy is supabase/dashboard/gcal.ts (the same file).
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CLIENT_ID =
  Deno.env.get('GOOGLE_CLIENT_ID') ?? '268365983604-fp0smjppmcr4cupe8uaj6e7092k6ng20.apps.googleusercontent.com';
const CLIENT_SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '';
const APP_URL = Deno.env.get('APP_URL') ?? 'https://shlomog12.github.io/shift-swaps/';
// Only calendars the app itself created: the app makes a separate "שמירות" calendar for each user and cannot see
// anything else in their Google Calendar.
const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const CALENDARS = 'https://www.googleapis.com/calendar/v3/calendars';
const CALENDAR_NAME = 'שמירות';
const eventsUrl = (calendarId: string) => `${CALENDARS}/${encodeURIComponent(calendarId)}/events`;
const APP_TAG = 'shift-swaps';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

// ---- Google OAuth ----

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }),
  });
  return (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  };
}

async function revoke(token: string) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(
    () => undefined,
  );
}

/** A fresh access token from the stored refresh token; null when the user withdrew the access. */
async function accessTokenFor(refreshToken: string): Promise<string | null> {
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  if (t.access_token) return t.access_token;
  if (t.error === 'invalid_grant') return null;
  throw new Error(`google token: ${t.error ?? 'unknown'}`);
}

// ---- Events (the same shape as the browser sync in src/lib/gcalSync.ts) ----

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
const israelLocal = (at: Date) => ISRAEL.format(at).replace(' ', 'T');
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const HOURS: Record<number, [string, string, string]> = {
  1: ['00:00:00', '03:00:00', '00:00–03:00'],
  2: ['03:00:00', '06:00:00', '03:00–06:00'],
};

interface ShiftRow {
  night: string;
  slot: number;
  swap_requested: boolean;
}

interface WantedEvent {
  key: string;
  summary: string;
  description: string;
  start: string;
  end: string;
}

function eventFor(s: ShiftRow): WantedEvent {
  const [from, to, label] = HOURS[s.slot];
  const day = new Date(`${s.night}T12:00:00Z`).getUTCDay();
  const nightLabel = `הלילה שבין ${DAYS[(day + 6) % 7]} ל${DAYS[day]}`;
  return {
    key: `${s.night}_${s.slot}`,
    summary: `שמירה ${label}${s.swap_requested ? ' · בקשת חילוף' : ''}`,
    description:
      `${nightLabel}.${s.swap_requested ? '\nיש בקשת חילוף פתוחה על המשמרת.' : ''}\n` +
      `לחילופים ולפרטים: ${APP_URL}\n\n` +
      'האירוע מתעדכן מאפליקציית המשמרות. שינוי או מחיקה כאן לא משנים את המשמרת, והאפליקציה תחזיר את האירוע כמו שהוא.',
    start: `${s.night}T${from}`,
    end: `${s.night}T${to}`,
  };
}

const eventBody = (e: WantedEvent) =>
  JSON.stringify({
    summary: e.summary,
    description: e.description,
    start: { dateTime: e.start, timeZone: 'Asia/Jerusalem' },
    end: { dateTime: e.end, timeZone: 'Asia/Jerusalem' },
    extendedProperties: { private: { app: APP_TAG, shift: e.key } },
    reminders: { useDefault: true },
  });

async function google(token: string, url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`google calendar ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res;
}

/** The user's "שמירות" calendar: the one made before, or a new one when there is none (or it was deleted). */
async function calendarFor(token: string, userId: string, known: string | null): Promise<string> {
  if (known) {
    const res = await fetch(`${CALENDARS}/${encodeURIComponent(known)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return known;
  }
  const made = (await (
    await google(token, CALENDARS, {
      method: 'POST',
      body: JSON.stringify({ summary: CALENDAR_NAME, timeZone: 'Asia/Jerusalem', description: `משמרות השמירה שלך, מתעדכן מהאפליקציה: ${APP_URL}` }),
    })
  ).json()) as { id: string };
  await db.from('gcal_links').update({ calendar_id: made.id }).eq('user_id', userId);
  return made.id;
}

/** Makes the calendar hold exactly `wanted`: adds, restores edited ones, removes the rest (ended ones stay). */
async function applyEvents(token: string, calendarId: string, wanted: WantedEvent[]) {
  const EVENTS = eventsUrl(calendarId);
  // Only events that have not ended: past shifts stay in the calendar as they were.
  const params = new URLSearchParams({
    privateExtendedProperty: `app=${APP_TAG}`,
    timeMin: new Date().toISOString(),
    singleEvents: 'true',
    maxResults: '2500',
  });
  const list = (await (await google(token, `${EVENTS}?${params}`)).json()) as {
    items?: {
      id: string;
      summary?: string;
      description?: string;
      start?: { dateTime?: string };
      end?: { dateTime?: string };
      extendedProperties?: { private?: Record<string, string> };
    }[];
  };
  const existing = new Map<string, { id: string; same: (w: WantedEvent) => boolean }>();
  for (const e of list.items ?? []) {
    const key = e.extendedProperties?.private?.shift;
    if (!key) continue;
    const start = e.start?.dateTime ? israelLocal(new Date(e.start.dateTime)) : '';
    const end = e.end?.dateTime ? israelLocal(new Date(e.end.dateTime)) : '';
    if (existing.has(key)) {
      await google(token, `${EVENTS}/${encodeURIComponent(e.id)}`, { method: 'DELETE' }); // a duplicate
      continue;
    }
    existing.set(key, {
      id: e.id,
      same: (w) => w.summary === e.summary && w.description === e.description && w.start === start && w.end === end,
    });
  }
  let changes = 0;
  for (const w of wanted) {
    const old = existing.get(w.key);
    if (!old) {
      await google(token, EVENTS, { method: 'POST', body: eventBody(w) });
      changes++;
    } else if (!old.same(w)) {
      await google(token, `${EVENTS}/${encodeURIComponent(old.id)}`, { method: 'PUT', body: eventBody(w) });
      changes++;
    }
    existing.delete(w.key);
  }
  for (const { id } of existing.values()) {
    await google(token, `${EVENTS}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    changes++;
  }
  return changes;
}

/** Syncs one user's calendar; records the time or the error on their link. */
async function syncUser(userId: string): Promise<{ ok: boolean; changes?: number; error?: string }> {
  const { data: link } = await db
    .from('gcal_links')
    .select('refresh_token, calendar_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (!link) return { ok: false, error: 'not_connected' };
  try {
    const token = await accessTokenFor(link.refresh_token);
    if (!token) {
      await db.from('gcal_links').update({ last_error: 'revoked' }).eq('user_id', userId);
      return { ok: false, error: 'revoked' };
    }
    const { data: rows, error } = await db.rpc('gcal_user_shifts', { p_user: userId });
    if (error) throw new Error(error.message);
    const now = israelLocal(new Date());
    // Every shift that has not ended (one in progress stays).
    const wanted = ((rows ?? []) as ShiftRow[]).map(eventFor).filter((e) => e.end > now);
    const calendarId = await calendarFor(token, userId, link.calendar_id);
    const changes = await applyEvents(token, calendarId, wanted);
    await db.from('gcal_links').update({ last_sync_at: new Date().toISOString(), last_error: null }).eq('user_id', userId);
    return { ok: true, changes };
  } catch (e) {
    const message = (e as Error).message.slice(0, 300);
    await db.from('gcal_links').update({ last_error: message }).eq('user_id', userId);
    return { ok: false, error: message };
  }
}

// ---- Requests ----

async function signedInUser(request: Request): Promise<string | null> {
  const jwt = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  if (!data.user) return null;
  // A token issued to an assistant through the OAuth server (it has a client_id) may not change anything.
  try {
    const payload = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (payload.client_id) return null;
  } catch {
    return null;
  }
  return data.user.id;
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (request.method !== 'POST') return reply({ error: 'method not allowed' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return reply({ error: 'bad request' }, 400);
  }

  // From the database trigger: claim the queued row, then sync its user.
  if (body.type === 'INSERT') {
    const id = (body.record as { id?: number } | undefined)?.id;
    const { data: row } = await db
      .from('gcal_outbox')
      .update({ started_at: new Date().toISOString() })
      .eq('id', id ?? -1)
      .is('started_at', null)
      .select('user_id')
      .maybeSingle();
    if (!row) return reply({ skipped: true });
    const result = await syncUser(row.user_id);
    await db.from('gcal_outbox').update({ done_at: new Date().toISOString(), error: result.error ?? null }).eq('id', id);
    return reply(result);
  }

  const userId = await signedInUser(request);
  if (!userId) return reply({ error: 'not signed in' }, 401);

  if (body.action === 'connect') {
    if (!CLIENT_SECRET) return reply({ error: 'server_not_configured' }, 500);
    const t = await tokenRequest({ grant_type: 'authorization_code', code: String(body.code ?? ''), redirect_uri: 'postmessage' });
    if (!t.access_token) return reply({ error: t.error_description ?? t.error ?? 'exchange_failed' }, 400);
    if (!(t.scope ?? '').split(' ').includes(SCOPE)) {
      await revoke(t.access_token);
      return reply({ error: 'scope_missing' }, 400);
    }
    if (!t.refresh_token) {
      // Access was granted before without a long-lived token: withdraw it, so the next try asks again.
      await revoke(t.access_token);
      return reply({ error: 'no_refresh_token' }, 409);
    }
    const { error } = await db
      .from('gcal_links')
      .upsert({ user_id: userId, refresh_token: t.refresh_token, last_error: null });
    if (error) return reply({ error: error.message }, 500);
    return reply(await syncUser(userId));
  }

  if (body.action === 'sync') return reply(await syncUser(userId));

  if (body.action === 'disconnect') {
    const { data: link } = await db
      .from('gcal_links')
      .select('refresh_token, calendar_id')
      .eq('user_id', userId)
      .maybeSingle();
    let removed = 0;
    if (link) {
      // "Remove from my calendar": delete the whole "שמירות" calendar the app made.
      if (body.removeEvents && link.calendar_id) {
        const token = await accessTokenFor(link.refresh_token).catch(() => null);
        if (token) {
          const res = await fetch(`${CALENDARS}/${encodeURIComponent(link.calendar_id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => null);
          if (res?.ok) removed = 1;
        }
      }
      await revoke(link.refresh_token);
      await db.from('gcal_links').delete().eq('user_id', userId);
    }
    return reply({ ok: true, removed });
  }

  return reply({ error: 'unknown action' }, 400);
});
