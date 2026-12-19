// The read-only tools of the MCP server: what an assistant (Claude, ChatGPT, Gemini…) can ask about the
// roster on behalf of the signed-in user. Pure logic over a `Data` source, so it can be tested without a
// database; index.ts implements `Data` with the user's own token, so the database rules decide what they see.

export type Slot = 1 | 2;

export interface ShiftRow {
  night: string; // YYYY-MM-DD: the day the shift hours fall on
  slot: Slot; // 1: 00:00–03:00, 2: 03:00–06:00
  assignee: string | null;
  swap_requested: boolean;
  swap_note?: string | null;
  swap_price?: number | null;
}

export interface Me {
  name: string | null;
  isAdmin: boolean;
}

export interface Data {
  me(): Promise<Me>;
  /** Every name on the roster. */
  names(): Promise<string[]>;
  /** Shifts with nights in [from, to], by night and slot. */
  shifts(from: string, to: string): Promise<ShiftRow[]>;
  /** The last night with someone on it: nights after it are not built yet. Empty when there is none. */
  builtUntil(): Promise<string>;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** What a tool returns: text for the assistant, and whether it is an error the assistant should handle. */
export interface ToolResult {
  text: string;
  isError?: boolean;
}

const TIME_ZONE = 'Asia/Jerusalem';
const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const HOURS: Record<Slot, string> = { 1: '00:00–03:00', 2: '03:00–06:00' };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

// ------------------------------------------------------------------------------------------------
// Dates (Israel time)

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function dayName(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** The current date and time in Israel: "YYYY-MM-DD" and "HH:MM". */
export function israelNow(now: Date): { date: string; time: string } {
  const values: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)) {
    values[part.type] = part.value;
  }
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

function hasStarted(s: { night: string; slot: Slot }, now: Date): boolean {
  const { date, time } = israelNow(now);
  return `${date}T${time}` >= `${s.night}T${s.slot === 1 ? '00:00' : '03:00'}`;
}

/** "יום חמישי 5.1.2027". */
function describeDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `יום ${dayName(iso)} ${d}.${m}.${y}`;
}

/** "יום חמישי 5.1.2027, 00:00–03:00 (הלילה שבין רביעי לחמישי)". */
export function describeShift(s: { night: string; slot: Slot }): string {
  return `${describeDay(s.night)}, ${HOURS[s.slot]} (הלילה שבין ${dayName(addDays(s.night, -1))} ל${dayName(s.night)})`;
}

// ------------------------------------------------------------------------------------------------
// Names

const FINAL: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };

/** Lower-case, no niqqud, punctuation or doubled spaces, final letters as regular ones. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/["'`׳״\-–.]/g, ' ')
    .replace(/[ךםןףץ]/g, (c) => FINAL[c])
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

export type NameMatch = { name: string } | { candidates: string[] };

/**
 * The roster name meant by `query`: the same name ignoring case, spaces, punctuation and final letters;
 * otherwise the only name sharing a whole word with it ("כהן" → "כהן משה") or one or two letters away.
 * Several such names: the candidates, closest first, for the assistant to ask which one.
 */
export function matchName(query: string, names: string[]): NameMatch {
  const q = normalizeName(query);
  if (!q) return { candidates: [] };
  const exact = names.find((n) => normalizeName(n) === q);
  if (exact) return { name: exact };
  const qWords = q.split(' ');
  const scored: [string, number][] = [];
  for (const name of names) {
    const n = normalizeName(name);
    const words = n.split(' ');
    const distance = levenshtein(q, n);
    const allowed = Math.min(q.length, n.length) <= 4 ? 1 : 2;
    if (qWords.every((w) => words.includes(w)) || words.every((w) => qWords.includes(w))) scored.push([name, 0]);
    else if (distance <= allowed) scored.push([name, distance]);
    else if (qWords.some((w) => w.length >= 2 && words.includes(w))) scored.push([name, allowed + 1]);
  }
  scored.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'he'));
  const best = scored.filter(([, score]) => score === scored[0]?.[1]);
  if (best.length === 1) return { name: best[0][0] };
  return { candidates: scored.slice(0, 8).map(([name]) => name) };
}

const sameName = (a: string | null | undefined, b: string) => Boolean(a && normalizeName(a) === normalizeName(b));

// ------------------------------------------------------------------------------------------------
// Tools

const dateArg = (description: string) => ({ type: 'string', pattern: ISO.source, description });

export const TOOLS: ToolDefinition[] = [
  {
    name: 'who_am_i',
    title: 'מי אני',
    description:
      "The signed-in user's name on the roster, whether they are an admin, and the current date and time in Israel. Call it first to know who 'I' / 'me' is and what 'today' and 'this week' mean.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'find_person',
    title: 'חיפוש שם ברשימה',
    description:
      'Finds how a person is written on the roster (names are usually "surname first-name", or a surname alone). Use it when a name is unclear or may be spelled differently.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'A name or part of one, in Hebrew.' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'person_shifts',
    title: 'המשמרות של מישהו',
    description:
      "A person's shifts, by who does them now (after swaps): the upcoming ones by default, from now on. Leave `name` out for the signed-in user's own shifts.",
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: "The person's name, as on the roster or close to it. Omit for me." },
        from: dateArg('First date (YYYY-MM-DD). Default: today.'),
        days: { type: 'integer', minimum: 1, maximum: 180, description: 'How many days from `from`. Default 60.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'swap_requests',
    title: 'מי מחפש חילוף',
    description:
      'Shifts whose owner is looking for someone to take them, that have not started yet, with the note and the amount offered when there is one.',
    inputSchema: {
      type: 'object',
      properties: {
        from: dateArg('First date (YYYY-MM-DD). Default: today.'),
        days: { type: 'integer', minimum: 1, maximum: 120, description: 'How many days from `from`. Default 7.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'open_shifts',
    title: 'משמרות פנויות',
    description: 'Shifts with nobody on them that have not started yet, within the nights already built on the roster.',
    inputSchema: {
      type: 'object',
      properties: {
        from: dateArg('First date (YYYY-MM-DD). Default: today.'),
        days: { type: 'integer', minimum: 1, maximum: 120, description: 'How many days from `from`. Default 14.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'roster',
    title: 'הלוח',
    description: 'Who is on each shift, night by night, for up to 31 nights.',
    inputSchema: {
      type: 'object',
      properties: {
        from: dateArg('First date (YYYY-MM-DD). Default: today.'),
        to: dateArg('Last date (YYYY-MM-DD). Default: 7 days after `from`.'),
      },
      additionalProperties: false,
    },
  },
];

class InputError extends Error {}

function range(args: Record<string, unknown>, today: string, defaultDays: number, maxDays: number) {
  const from = args.from === undefined ? today : String(args.from);
  if (!ISO.test(from)) throw new InputError('`from` must be a date as YYYY-MM-DD.');
  const days = args.days === undefined ? defaultDays : Number(args.days);
  if (!Number.isInteger(days) || days < 1 || days > maxDays) throw new InputError(`\`days\` must be 1 to ${maxDays}.`);
  return { from, to: addDays(from, days - 1) };
}

const shiftOut = (s: ShiftRow) => ({ date: s.night, slot: s.slot, hours: HOURS[s.slot], when: describeShift(s) });
const json = (value: unknown): ToolResult => ({ text: JSON.stringify(value, null, 2) });

export async function runTool(
  name: string,
  args: Record<string, unknown>,
  data: Data,
  now: Date = new Date(),
): Promise<ToolResult> {
  const today = israelNow(now).date;
  try {
    switch (name) {
      case 'who_am_i': {
        const me = await data.me();
        const { date, time } = israelNow(now);
        return json({
          name: me.name,
          is_admin: me.isAdmin,
          now_in_israel: `${date} ${time}`,
          today: describeDay(date),
          ...(me.name ? {} : { note: 'No roster name is linked to this account, so it has no shifts of its own.' }),
        });
      }

      case 'find_person': {
        const query = String(args.query ?? '').trim();
        if (!query) throw new InputError('`query` is required.');
        const names = await data.names();
        const match = matchName(query, names);
        return json('name' in match ? { found: match.name } : { found: null, candidates: match.candidates });
      }

      case 'person_shifts': {
        const { from, to } = range(args, today, 60, 180);
        let person: string;
        if (args.name === undefined || String(args.name).trim() === '') {
          const me = await data.me();
          if (!me.name) return { text: 'No roster name is linked to this account, so it has no shifts of its own.', isError: true };
          person = me.name;
        } else {
          const match = matchName(String(args.name), await data.names());
          if (!('name' in match)) {
            return json({
              error: match.candidates.length ? 'Several names match; ask which one is meant.' : 'No such name on the roster.',
              candidates: match.candidates,
            });
          }
          person = match.name;
        }
        const shifts = (await data.shifts(from, to)).filter((s) => sameName(s.assignee, person) && (from !== today || !hasStarted(s, now)));
        return json({ name: person, from, to, count: shifts.length, shifts: shifts.map(shiftOut) });
      }

      case 'swap_requests': {
        const { from, to } = range(args, today, 7, 120);
        const shifts = (await data.shifts(from, to)).filter((s) => s.swap_requested && s.assignee && !hasStarted(s, now));
        return json({
          from,
          to,
          count: shifts.length,
          requests: shifts.map((s) => ({
            ...shiftOut(s),
            owner: s.assignee,
            ...(s.swap_note ? { note: s.swap_note } : {}),
            ...(s.swap_price ? { pays_ils: s.swap_price } : {}),
          })),
        });
      }

      case 'open_shifts': {
        const { from, to } = range(args, today, 14, 120);
        const until = await data.builtUntil();
        const last = until && until < to ? until : to;
        const shifts = until ? (await data.shifts(from, last)).filter((s) => !s.assignee && !hasStarted(s, now)) : [];
        return json({
          from,
          to,
          roster_built_until: until || null,
          count: shifts.length,
          open: shifts.map(shiftOut),
        });
      }

      case 'roster': {
        const from = args.from === undefined ? today : String(args.from);
        const to = args.to === undefined ? addDays(from, 7) : String(args.to);
        if (!ISO.test(from) || !ISO.test(to)) throw new InputError('Dates must be YYYY-MM-DD.');
        if (to < from) throw new InputError('`to` is before `from`.');
        if (to > addDays(from, 30)) throw new InputError('At most 31 nights at a time.');
        const byNight = new Map<string, Record<string, string | null>>();
        for (const s of await data.shifts(from, to)) {
          const row = byNight.get(s.night) ?? { first: null, second: null };
          row[s.slot === 1 ? 'first' : 'second'] = s.assignee;
          byNight.set(s.night, row);
        }
        return json({
          from,
          to,
          hours: { first: HOURS[1], second: HOURS[2] },
          nights: [...byNight].map(([night, row]) => ({ date: night, day: describeDay(night), ...row })),
        });
      }

      default:
        return { text: `Unknown tool: ${name}`, isError: true };
    }
  } catch (e) {
    if (e instanceof InputError) return { text: e.message, isError: true };
    throw e;
  }
}

/** For the server's instructions: how the roster works, so answers about dates and hours come out right. */
export const INSTRUCTIONS = `Shift roster of a night watch (in Israel; all dates and times are Israel time).
Every night has two shifts: the first 00:00–03:00 and the second 03:00–06:00. A shift is dated by the day its hours fall on, so the shift dated Thursday at 00:00 is in the night between Wednesday and Thursday; say it that way to avoid confusion.
Names on the roster are usually "surname first-name", or a surname alone. Use find_person when a name is unclear.
"Now" means who does the shift after swaps. These tools only read; changes (taking a shift, asking for a swap) are made in the app.
Answer in the user's language (usually Hebrew).`;
