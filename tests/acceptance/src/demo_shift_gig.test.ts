// T1305: the demo helper that moves one gig in time. Only the pure parts are tested here (argument parsing, the
// localhost / mesero_demo guard, Puerto Rico time, the SQL builders). Nothing connects to a database.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Statement {
  table: string;
  text: string;
  values: unknown[];
}
interface ShiftGigModule {
  parseArgs(argv: string[]): { minutes: number; shiftId?: string; from?: string; dryRun: boolean };
  assertDemoTarget(url: string): string;
  prDate(now: Date): string;
  prInstant(ymd: string, hhmm: string): Date;
  formatPR(date: Date): string;
  buildPickSql(selector: { kind: string; [k: string]: unknown }): { text: string; values: unknown[] };
  buildMoveStatements(shiftId: string, minutes: number): Statement[];
}

const modulePath = fileURLToPath(new URL('../../../scripts/demo/shift-gig.mjs', import.meta.url));
const load = async (): Promise<ShiftGigModule> => (await import(pathToFileURL(modulePath).href)) as ShiftGigModule;

const SHIFT_ID = '9f1c2e4a-3b5d-4e6f-8a7b-0c1d2e3f4a5b';

describe('demo helper: shift-gig argument parsing', () => {
  it('reads --minutes (signed) with an optional --shift or --from and --dry-run', async () => {
    const m = await load();
    expect(m.parseArgs(['--minutes', '-60'])).toEqual({ minutes: -60, shiftId: undefined, from: undefined, dryRun: false });
    expect(m.parseArgs(['--minutes', '30', '--shift', SHIFT_ID, '--dry-run'])).toEqual({
      minutes: 30,
      shiftId: SHIFT_ID,
      from: undefined,
      dryRun: true,
    });
    expect(m.parseArgs(['--from', '16:05', '--minutes', '-60']).from).toBe('16:05');
  });

  it('refuses a missing, zero, fractional or huge --minutes', async () => {
    const m = await load();
    expect(() => m.parseArgs([])).toThrow(/--minutes is required/);
    expect(() => m.parseArgs(['--minutes', '0'])).toThrow(/must not be 0/);
    expect(() => m.parseArgs(['--minutes', '1.5'])).toThrow(/whole number/);
    expect(() => m.parseArgs(['--minutes', '-60x'])).toThrow(/whole number/);
    expect(() => m.parseArgs(['--minutes', String(8 * 24 * 60)])).toThrow(/within one week/);
  });

  it('refuses a malformed --shift, a malformed --from, both selectors, and unknown flags', async () => {
    const m = await load();
    expect(() => m.parseArgs(['--minutes', '-60', '--shift', "x'; DROP TABLE shift; --"])).toThrow(/uuid/);
    expect(() => m.parseArgs(['--minutes', '-60', '--from', '4pm'])).toThrow(/HH:MM/);
    expect(() => m.parseArgs(['--minutes', '-60', '--from', '24:00'])).toThrow(/HH:MM/);
    expect(() => m.parseArgs(['--minutes', '-60', '--shift', SHIFT_ID, '--from', '16:00'])).toThrow(/not both/);
    expect(() => m.parseArgs(['--minutes', '-60', '--force'])).toThrow(/unknown argument/);
    expect(() => m.parseArgs(['--minutes'])).toThrow(/needs a value/);
    expect(() => m.parseArgs(['--minutes', '--dry-run'])).toThrow(/needs a value/);
  });
});

describe('demo helper: target guard', () => {
  it('accepts mesero_demo on localhost and 127.0.0.1 with any port and credentials', async () => {
    const m = await load();
    expect(m.assertDemoTarget('postgresql://postgres@localhost:54329/mesero_demo')).toBe('mesero_demo');
    expect(m.assertDemoTarget('postgres://postgres:pw@127.0.0.1:5432/mesero_demo')).toBe('mesero_demo');
  });

  it('refuses any other host, database name, scheme or missing database', async () => {
    const m = await load();
    const bad = [
      'postgresql://postgres@db.example.com:5432/mesero_demo',
      'postgresql://postgres@localhost:54329/mesero',
      'postgresql://postgres@localhost:54329/mesero_demo_copy',
      'postgresql://postgres@localhost:54329/events_test',
      'postgresql://postgres@localhost:54329/',
      'postgresql://postgres@localhost:54329',
      'postgresql://postgres@localhost:54329/prod/mesero_demo',
      'mysql://postgres@localhost:3306/mesero_demo',
      'postgresql://postgres@localhost:54329/mesero_demo?host=db.example.com',
      'not a url',
    ];
    for (const url of bad) {
      expect(() => m.assertDemoTarget(url)).toThrow(/refusing to run/);
    }
  });

  it('never echoes the URL in the refusal (it can hold a password)', async () => {
    const m = await load();
    try {
      m.assertDemoTarget('postgresql://postgres:hunter2@db.example.com:5432/mesero_demo');
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toMatch(/hunter2|db\.example/);
    }
  });
});

describe('demo helper: Puerto Rico time', () => {
  it('turns a Puerto Rico wall-clock time into the right instant (UTC-4, no DST)', async () => {
    const m = await load();
    expect(m.prInstant('2026-12-05', '16:00').toISOString()).toBe('2026-12-05T20:00:00.000Z');
    expect(m.prInstant('2026-07-01', '00:30').toISOString()).toBe('2026-07-01T04:30:00.000Z');
  });

  it('reads the Puerto Rico date and minute back from an instant', async () => {
    const m = await load();
    // 02:00 UTC on the 5th is 22:00 on the 4th in Puerto Rico.
    expect(m.prDate(new Date('2026-12-05T02:00:00.000Z'))).toBe('2026-12-04');
    expect(m.formatPR(new Date('2026-12-05T20:05:00.000Z'))).toBe('2026-12-05 16:05');
    expect(m.formatPR(m.prInstant('2026-12-05', '09:30'))).toBe('2026-12-05 09:30');
  });

  it('rejects malformed date or time input', async () => {
    const m = await load();
    expect(() => m.prInstant('12/05/2026', '16:00')).toThrow(/YYYY-MM-DD/);
    expect(() => m.prInstant('2026-12-05', '4pm')).toThrow(/HH:MM/);
  });
});

describe('demo helper: SQL builders', () => {
  it('picks the earliest upcoming gig by id, not by string interpolation', async () => {
    const m = await load();
    const next = m.buildPickSql({ kind: 'next', now: new Date('2026-12-05T18:00:00Z') });
    expect(next.text).toMatch(/FROM workforce\.shift WHERE source = \$1 AND start_at > \$2 ORDER BY start_at, id LIMIT 1/);
    expect(next.values).toEqual(['GIG', new Date('2026-12-05T18:00:00Z')]);

    const byId = m.buildPickSql({ kind: 'shift', id: SHIFT_ID });
    expect(byId.text).toContain('id = $2');
    expect(byId.text).not.toContain(SHIFT_ID);
    expect(byId.values).toEqual(['GIG', SHIFT_ID]);

    const at = m.buildPickSql({ kind: 'at', ymd: '2026-12-05', hhmm: '16:00' });
    expect(at.text).toContain('start_at >= $2 AND start_at < $3');
    expect(at.values).toEqual(['GIG', new Date('2026-12-05T20:00:00Z'), new Date('2026-12-05T20:01:00Z')]);
  });

  it('moves the shift, posting and SHIFT block with the same minutes and the same shift id', async () => {
    const m = await load();
    const stmts = m.buildMoveStatements(SHIFT_ID, -60);
    expect(stmts.map((s) => s.table)).toEqual(['workforce.shift', 'marketplace.posting', 'calendar.occupancy_block']);
    for (const s of stmts) {
      expect(s.values).toEqual(expect.arrayContaining([-60]));
      expect(s.values).toContain(SHIFT_ID);
      expect(s.text).not.toContain(SHIFT_ID);
      expect(s.text).not.toContain('-60');
      expect(s.text).toMatch(/start_at = start_at \+ \(\$2::int \* interval '1 minute'\)/);
      expect(s.text).toMatch(/end_at = end_at \+ \(\$2::int \* interval '1 minute'\)/);
    }
  });

  it('links the rows the right way: posting by shift_id, block by kind SHIFT and source_id', async () => {
    const m = await load();
    const [shift, posting, block] = m.buildMoveStatements(SHIFT_ID, 60);
    expect(shift?.text).toMatch(/UPDATE workforce\.shift .* WHERE id = \$1/);
    expect(posting?.text).toMatch(/UPDATE marketplace\.posting .* WHERE shift_id = \$1/);
    expect(block?.text).toMatch(/UPDATE calendar\.occupancy_block .* WHERE kind = 'SHIFT' AND source_id = \$1/);
    expect(block?.text).not.toMatch(/RESERVED/);
  });
});
