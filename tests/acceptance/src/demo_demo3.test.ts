// T1502: the DEMO3 seed (scripts/demo/demo3.mjs plan, setup.mjs --demo3). Pure checks on the plan, plus the setup dry
// run and its database guard as a child process. Nothing connects to a database or a service, and nothing is written.
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Window {
  days: number[];
  start: number;
  end: number;
}
interface Staff {
  key: string;
  n: number;
  name: string;
  existing?: boolean;
  positions: string[];
  availability: Window[];
  dayOff?: number;
}
interface PlannedShift {
  i: number;
  weekday: number;
  date: string;
  start: number;
  end: number;
  position: string;
  staffKey: string;
  startAt: string;
  endAt: string;
  outsideAvailability: boolean;
}
interface Plan {
  currentWeekStart: string;
  lastWeekStart: string;
  staff: Staff[];
  shifts: PlannedShift[];
  gig: { staffKey: string; restaurant: { id: string }; weekday: number; date: string; start: number; end: number; startAt: string; endAt: string };
  overlaps: PlannedShift[];
  copied: number;
  skippedPast: number;
  clashes: PlannedShift[];
  publish: { from: string; to: string };
}
interface Demo3Module {
  STAFF: Staff[];
  POSITIONS: Record<string, string>;
  LA_PLACITA: { id: string };
  EL_FOGON: { id: string };
  planDemo3(now?: Date): Plan;
  availabilityRules(staff: Staff): { kind: string; weekday: number; startMinute: number; endMinute: number; timezone: string }[];
  coreRows(): { user: { id: string; name: string; phoneNumber: string; email: string }; membership: { id: string; userId: string; restaurantId: string; status: string; role: string }; grant: { sourceId: string; reason: string; workerUserId: string } }[];
  keyFor(label: string): string;
  mondayOf(ymd: string): string;
  prDate(now: Date): string;
}

const root = fileURLToPath(new URL('../../../', import.meta.url));
const load = async (): Promise<Demo3Module> => (await import(pathToFileURL(root + 'scripts/demo/demo3.mjs').href)) as Demo3Module;
const setupScript = fileURLToPath(new URL('../../../scripts/demo/setup.mjs', import.meta.url));

// A Wednesday at 10:00 in Puerto Rico (14:00 UTC): the current week starts Monday 2026-12-07.
const NOW = new Date('2026-12-09T14:00:00Z');

describe('DEMO3 plan', () => {
  it('has 8 staff across Mesero/a, Bartender, Cocinero/a, Ayudante de mesa and Anfitrión', async () => {
    const m = await load();
    expect(m.STAFF).toHaveLength(8);
    const covered = new Set(m.STAFF.flatMap((s) => s.positions));
    for (const code of ['SERVER', 'BARTENDER', 'COOK', 'BUSSER', 'HOST']) expect(covered).toContain(code);
    expect(new Set(m.STAFF.map((s) => s.n)).size).toBe(8);
  });

  it('adds only fake 555-01xx demo phones to Core, with active memberships and HIRE grants at La Placita', async () => {
    const m = await load();
    const rows = m.coreRows();
    expect(rows).toHaveLength(m.STAFF.filter((s) => !s.existing).length);
    for (const r of rows) {
      expect(r.user.phoneNumber).toMatch(/^\+178755501\d\d$/);
      expect(r.user.email).toMatch(/@phone\.mesero\.invalid$/);
      expect(r.membership).toMatchObject({ userId: r.user.id, restaurantId: m.LA_PLACITA.id, status: 'ACTIVE', role: 'STAFF' });
      expect(r.grant).toMatchObject({ sourceId: r.membership.id, reason: 'HIRE', workerUserId: r.user.id });
    }
  });

  it('gives weekly availability (some partial, one with a day off) as valid Calendar rules', async () => {
    const m = await load();
    const withDayOff = m.STAFF.filter((s) => s.dayOff !== undefined);
    expect(withDayOff).toHaveLength(1);
    expect(withDayOff[0]!.availability.some((w) => w.days.includes(withDayOff[0]!.dayOff!))).toBe(false);
    expect(m.STAFF.some((s) => s.availability.some((w) => w.end - w.start < 12 * 60))).toBe(true);
    for (const s of m.STAFF) {
      for (const r of m.availabilityRules(s)) {
        expect(r.kind).toBe('WEEKLY');
        expect(r.weekday).toBeGreaterThanOrEqual(0);
        expect(r.weekday).toBeLessThanOrEqual(6);
        expect(r.startMinute).toBeLessThan(r.endMinute);
        expect(r.endMinute).toBeLessThanOrEqual(1440);
        expect(r.timezone).toBe('America/Puerto_Rico');
      }
    }
  });

  it('fills last week (Puerto Rico weeks) with staffed shifts, no person double-booked, one availability clash', async () => {
    const m = await load();
    const plan = m.planDemo3(NOW);
    expect(plan.currentWeekStart).toBe('2026-12-07');
    expect(plan.lastWeekStart).toBe('2026-11-30');
    expect(plan.shifts.length).toBeGreaterThanOrEqual(24);
    const from = Date.parse(plan.publish.from);
    const to = Date.parse(plan.publish.to);
    expect(new Date(from).toISOString()).toBe('2026-11-30T04:00:00.000Z');
    for (const s of plan.shifts) {
      expect(Date.parse(s.startAt)).toBeGreaterThanOrEqual(from);
      expect(Date.parse(s.startAt)).toBeLessThan(to);
      expect(Date.parse(s.endAt)).toBeGreaterThan(Date.parse(s.startAt));
      expect(Object.keys(m.POSITIONS)).toContain(s.position);
    }
    // Every staff member works last week; nobody has two shifts at once.
    expect(new Set(plan.shifts.map((s) => s.staffKey)).size).toBe(8);
    for (const a of plan.shifts) {
      for (const b of plan.shifts) {
        if (a.i < b.i && a.staffKey === b.staffKey) {
          expect(Date.parse(a.startAt) < Date.parse(b.endAt) && Date.parse(b.startAt) < Date.parse(a.endAt)).toBe(false);
        }
      }
    }
    expect(plan.clashes).toHaveLength(1);
  });

  it('books the gig elsewhere in the current week, overlapping exactly one copied La Placita shift of that person', async () => {
    const m = await load();
    const plan = m.planDemo3(NOW);
    expect(plan.gig.restaurant.id).toBe(m.EL_FOGON.id);
    expect(plan.gig.date >= plan.currentWeekStart).toBe(true);
    expect(plan.overlaps).toHaveLength(1);
    const copy = plan.overlaps[0]!;
    expect(copy.staffKey).toBe(plan.gig.staffKey);
    const copyStart = Date.parse(copy.startAt) + 7 * 86_400_000;
    const copyEnd = Date.parse(copy.endAt) + 7 * 86_400_000;
    expect(copyStart < Date.parse(plan.gig.endAt) && Date.parse(plan.gig.startAt) < copyEnd).toBe(true);
  });

  it('counts the copies "Copiar semana anterior" skips because they would fall on a past day (T1504)', async () => {
    const m = await load();
    const wednesday = m.planDemo3(NOW); // Tuesday's four shifts are already past
    expect(wednesday.skippedPast).toBe(4);
    expect(wednesday.copied).toBe(wednesday.shifts.length - 4);
    expect(m.planDemo3(new Date('2026-12-07T14:00:00Z')).skippedPast).toBe(0); // Monday: nothing is past
  });

  it('uses stable UUID-shaped Idempotency-Keys', async () => {
    const m = await load();
    expect(m.keyFor('shift:2026-11-30:0')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(m.keyFor('shift:2026-11-30:0')).toBe(m.keyFor('shift:2026-11-30:0'));
    expect(m.keyFor('shift:2026-11-30:1')).not.toBe(m.keyFor('shift:2026-11-30:0'));
  });

  it('takes the Puerto Rico date, not UTC, at night', async () => {
    const m = await load();
    // Monday 2026-12-07 at 01:00 UTC is still Sunday 2026-12-06 in Puerto Rico.
    expect(m.prDate(new Date('2026-12-07T01:00:00Z'))).toBe('2026-12-06');
    expect(m.mondayOf('2026-12-06')).toBe('2026-11-30');
  });
});

describe('setup --demo3: database guard and dry run', () => {
  it('lists the staff, availability, last week and the overlapping gig, exits 0, and prints no phone', () => {
    const ok = spawnSync(process.execPath, [setupScript, '--demo3', '--dry-run'], {
      env: { ...process.env, DEMO_PG: 'postgresql://postgres@localhost:54329' },
      encoding: 'utf8',
    });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('nothing is written');
    expect(ok.stdout).toContain('DEMO3 (--demo3)');
    expect(ok.stdout).toMatch(/staff at La Placita \(8\)/);
    for (const name of ['Ana Rodríguez', 'Valeria Cruz', 'Héctor Rosado', 'Camila Reyes']) expect(ok.stdout).toContain(name);
    expect(ok.stdout).toContain('availability (calendar, weekly rules shared with La Placita');
    expect(ok.stdout).toContain('(day off: mar)');
    expect(ok.stdout).toMatch(/last week's shifts \(workforce, week of \d{4}-\d{2}-\d{2}; \d+ shifts, all staffed, then published\)/);
    expect(ok.stdout).toContain('gig elsewhere (El Fogón');
    expect(ok.stdout).toMatch(/overlaps his La Placita Bartender shift/);
    expect(ok.stdout).toMatch(/Abiertos por ocupación 1/);
    expect(ok.stdout).not.toMatch(/\+1787|787-555/);
  });

  it('without --demo3 the dry run has no DEMO3 part', () => {
    const plain = spawnSync(process.execPath, [setupScript, '--dry-run'], {
      env: { ...process.env, DEMO_PG: 'postgresql://postgres@localhost:54329' },
      encoding: 'utf8',
    });
    expect(plain.status).toBe(0);
    expect(plain.stdout).not.toContain('DEMO3');
  });

  it('refuses a non-local DEMO_PG with --demo3 and does not echo it', () => {
    for (const url of ['postgresql://postgres:hunter2@db.example.com:5432', 'postgresql://postgres@localhost:54329/mesero_demo']) {
      const refused = spawnSync(process.execPath, [setupScript, '--demo3', '--dry-run'], {
        env: { ...process.env, DEMO_PG: url },
        encoding: 'utf8',
      });
      expect(refused.status).toBe(1);
      expect(refused.stderr).toContain('refusing to run');
      expect(refused.stdout).not.toContain('DEMO3');
      expect(refused.stdout + refused.stderr).not.toMatch(/hunter2|db\.example/);
    }
  });
});
