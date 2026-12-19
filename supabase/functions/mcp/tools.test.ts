import { describe, expect, it } from 'vitest';
import { handleBody } from './protocol.ts';
import { describeShift, matchName, runTool, type Data, type ShiftRow } from './tools.ts';

const NAMES = ['כהן משה', 'כהן יאר', 'גליק', 'שטרן ידידיה', 'שטרן יהונתן', 'ריבלין', 'סלמה'];

/** 19.12.2026 22:00 in Israel (20:00 UTC): before the night of the 20th. */
const NOW = new Date('2026-12-19T20:00:00Z');

function data(shifts: ShiftRow[], me = { name: 'גליק', isAdmin: true }, builtUntil = '2026-12-31'): Data {
  return {
    me: async () => me,
    names: async () => NAMES,
    shifts: async (from, to) => shifts.filter((s) => s.night >= from && s.night <= to),
    builtUntil: async () => builtUntil,
  };
}

const shift = (night: string, slot: 1 | 2, assignee: string | null, extra: Partial<ShiftRow> = {}): ShiftRow => ({
  night,
  slot,
  assignee,
  swap_requested: false,
  ...extra,
});

const parse = async (p: Promise<{ text: string; isError?: boolean }>) => JSON.parse((await p).text);

describe('matchName', () => {
  it('finds a name whatever the spaces, case or final letters', () => {
    expect(matchName('  כהן   משה ', NAMES)).toEqual({ name: 'כהן משה' });
  });

  it('finds a name written in the other order, or by a unique surname', () => {
    expect(matchName('משה כהן', NAMES)).toEqual({ name: 'כהן משה' });
    expect(matchName('ריבלין חגי', NAMES)).toEqual({ name: 'ריבלין' });
  });

  it('asks which one when a surname is shared', () => {
    expect(matchName('שטרן', NAMES)).toEqual({ candidates: ['שטרן ידידיה', 'שטרן יהונתן'] });
  });

  it('tolerates a typo', () => {
    expect(matchName('ריבלן', NAMES)).toEqual({ name: 'ריבלין' });
  });
});

describe('describeShift', () => {
  it('names the day, the hours and the night', () => {
    expect(describeShift({ night: '2027-01-07', slot: 2 })).toBe('יום חמישי 7.1.2027, 03:00–06:00 (הלילה שבין רביעי לחמישי)');
  });
});

describe('tools', () => {
  const shifts = [
    shift('2026-12-19', 1, 'כהן משה'), // already started
    shift('2026-12-20', 1, 'כהן משה', { swap_requested: true, swap_note: 'יש לי מבחן', swap_price: 50 }),
    shift('2026-12-20', 2, 'גליק'),
    shift('2026-12-22', 1, null),
    shift('2026-12-22', 2, 'גליק', { swap_requested: true }),
    shift('2027-01-10', 1, 'כהן משה'),
    shift('2027-01-10', 2, null), // after the roster is built: not open
  ];

  it("person_shifts: someone's upcoming shifts, by a name written differently", async () => {
    const out = await parse(runTool('person_shifts', { name: 'משה כהן' }, data(shifts), NOW));
    expect(out.name).toBe('כהן משה');
    expect(out.shifts.map((s: { date: string }) => s.date)).toEqual(['2026-12-20', '2027-01-10']);
  });

  it('person_shifts: my own shifts without a name', async () => {
    const out = await parse(runTool('person_shifts', {}, data(shifts), NOW));
    expect(out.name).toBe('גליק');
    expect(out.count).toBe(2);
  });

  it('person_shifts: several matching names are returned to ask', async () => {
    const out = await parse(runTool('person_shifts', { name: 'שטרן' }, data(shifts), NOW));
    expect(out.candidates).toHaveLength(2);
  });

  it('swap_requests: this week, with the note and the amount', async () => {
    const out = await parse(runTool('swap_requests', {}, data(shifts), NOW));
    expect(out.requests).toEqual([
      expect.objectContaining({ date: '2026-12-20', owner: 'כהן משה', note: 'יש לי מבחן', pays_ils: 50 }),
      expect.objectContaining({ date: '2026-12-22', owner: 'גליק' }),
    ]);
  });

  it('open_shifts: empty shifts within the built roster only', async () => {
    const out = await parse(runTool('open_shifts', { days: 60 }, data(shifts), NOW));
    expect(out.open.map((s: { date: string }) => s.date)).toEqual(['2026-12-22']);
  });

  it('roster: night by night, at most 31 nights', async () => {
    const out = await parse(runTool('roster', { from: '2026-12-20', to: '2026-12-22' }, data(shifts), NOW));
    expect(out.nights).toEqual([
      { date: '2026-12-20', day: 'יום ראשון 20.12.2026', first: 'כהן משה', second: 'גליק' },
      { date: '2026-12-22', day: 'יום שלישי 22.12.2026', first: null, second: 'גליק' },
    ]);
    const tooLong = await runTool('roster', { from: '2026-12-01', to: '2027-02-01' }, data(shifts), NOW);
    expect(tooLong.isError).toBe(true);
  });

  it('who_am_i: the name and Israel time', async () => {
    const out = await parse(runTool('who_am_i', {}, data(shifts), NOW));
    expect(out).toMatchObject({ name: 'גליק', is_admin: true, now_in_israel: '2026-12-19 22:00' });
  });

  it('rejects a bad date', async () => {
    expect((await runTool('swap_requests', { from: '20.12' }, data(shifts), NOW)).isError).toBe(true);
  });
});

describe('protocol', () => {
  const call = (body: unknown) => handleBody(JSON.stringify(body), data([shift('2026-12-20', 1, 'גליק')]), NOW);

  it('initializes with the client version it knows', async () => {
    const out = (await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })) as {
      result: { protocolVersion: string; capabilities: unknown };
    };
    expect(out.result.protocolVersion).toBe('2025-06-18');
    expect(out.result.capabilities).toEqual({ tools: { listChanged: false } });
  });

  it('lists read-only tools', async () => {
    const out = (await call({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as { result: { tools: { annotations: { readOnlyHint: boolean } }[] } };
    expect(out.result.tools.length).toBeGreaterThan(4);
    expect(out.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it('calls a tool', async () => {
    const out = (await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'person_shifts', arguments: {} } })) as {
      result: { content: { text: string }[]; isError: boolean };
    };
    expect(out.result.isError).toBe(false);
    expect(JSON.parse(out.result.content[0].text).count).toBe(1);
  });

  it('answers nothing to a notification, and an error to an unknown method', async () => {
    expect(await call({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(await call({ jsonrpc: '2.0', id: 4, method: 'nope' })).toMatchObject({ error: { code: -32601 } });
  });

  it('answers a batch', async () => {
    const out = await call([
      { jsonrpc: '2.0', id: 5, method: 'ping' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
    ]);
    expect(out).toEqual([{ jsonrpc: '2.0', id: 5, result: {} }]);
  });
});
