import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APPS, CADENCES, JOBS, cadence, schedulesFor, vercelConfig } from './schedules';

const root = fileURLToPath(new URL('../../../', import.meta.url));

describe('vercel config (T903)', () => {
  it.each([[undefined], [''], ['daily'], [' DAILY ']])('cadence %s → daily (the 2026-12-03 default)', (v) => {
    expect(cadence(v)).toBe('daily');
  });

  it('accepts 15m and minute; rejects typos so the build fails', () => {
    expect(cadence('15m')).toBe('15m');
    expect(cadence('minute')).toBe('minute');
    expect(() => cadence('hourly')).toThrow(/OUTBOX_DRAIN_SCHEDULE/);
  });

  it('every app runs in iad1 with GET path schedules', () => {
    for (const app of APPS) {
      const c = vercelConfig(app, { OUTBOX_DRAIN_SCHEDULE: '15m' });
      expect(c.regions).toEqual(['iad1']);
      for (const s of Object.values(c.schedules!)) {
        expect(s).toMatchObject({ requestMethod: 'GET' });
        expect((s as { path: string }).path).toMatch(/^\/api\/internal\//);
      }
    }
  });

  it('frequent jobs follow the switch; nightly ones keep their time in Puerto Rico', () => {
    const m = schedulesFor('marketplace', { OUTBOX_DRAIN_SCHEDULE: 'minute' });
    expect(m['offers-expire']!.schedule).toBe(CADENCES.minute);
    expect(m['recommendations-refresh']).toMatchObject({ schedule: '30 3 * * *', timezone: 'America/Puerto_Rico' });
    expect(schedulesFor('web', {})['outbox-drain']!.schedule).toBe(CADENCES.daily);
  });

  it('every scheduled path is a real route that checks the cron secret', () => {
    for (const app of APPS) {
      for (const job of Object.values(JOBS[app])) {
        const src = readFileSync(`${root}apps/${app}/src/app${job.path}/route.ts`, 'utf8');
        expect(src, `${app}${job.path}`).toMatch(/hasCronSecret|outboxDrainRoute/);
        expect(src, `${app}${job.path}`).toMatch(/export (async function|const) GET\b/);
      }
    }
  });

  it('every route that checks the cron secret is scheduled', () => {
    for (const app of APPS) {
      const scheduled = new Set(Object.values(JOBS[app]).map((j) => j.path));
      const cronRoutes = listRoutes(`${root}apps/${app}/src/app`).filter((f) =>
        /hasCronSecret|outboxDrainRoute/.test(readFileSync(f, 'utf8')),
      );
      for (const f of cronRoutes) {
        const path = f.slice(`${root}apps/${app}/src/app`.length).replace(/\\/g, '/').replace(/\/route\.ts$/, '');
        expect(scheduled.has(path), `${app}${path} is not scheduled`).toBe(true);
      }
    }
  });

  it('each app has a vercel.ts that uses this module', () => {
    for (const app of APPS) {
      const src = readFileSync(`${root}apps/${app}/vercel.ts`, 'utf8');
      expect(src).toContain(`vercelConfig('${app}', process.env)`);
    }
  });
});

function listRoutes(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return listRoutes(p);
    return n === 'route.ts' ? [p] : [];
  });
}
