// Vercel project config for every app (T903). Each app's vercel.ts imports this file by RELATIVE path and calls
// vercelConfig(app, process.env). Keep it free of runtime imports: vercel.ts is evaluated at build time, outside
// the app bundle. Docs: docs/deploy.md.
import type { VercelConfig } from '@vercel/config/v1';

export const APPS = ['web', 'workforce', 'calendar', 'marketplace', 'payments', 'notifications'] as const;
export type App = (typeof APPS)[number];

/** All functions run next to the Neon database (us-east-1). */
export const REGION = 'iad1';

/**
 * OUTBOX_DRAIN_SCHEDULE (build-time, per project) sets the cadence of the time-sensitive jobs:
 * - `daily`  : once a day (events then rely on the inline publish after commit).
 * - `15m`    : every 15 minutes, the fastest Vercel Hobby allows for Schedules. Default (user, 2026-12-04).
 * - `minute` : every minute (Pro).
 * Anything else fails the build.
 */
export const CADENCES = { daily: '7 5 * * *', '15m': '*/15 * * * *', minute: '* * * * *' } as const;
export type Cadence = keyof typeof CADENCES;

export function cadence(value: string | undefined): Cadence {
  const key = (value ?? '15m').trim().toLowerCase() || '15m';
  if (!(key in CADENCES)) throw new Error(`OUTBOX_DRAIN_SCHEDULE must be "daily", "15m" or "minute" (got "${key}")`);
  return key as Cadence;
}

type Job = { path: string; when: 'frequent' | 'hourly' | 'nightly'; at?: string };

/** Every scheduled route. Paths are the routes guarded by hasCronSecret / outboxDrainRoute (GET + CRON_SECRET). */
export const JOBS: Record<App, Record<string, Job>> = {
  web: {
    'outbox-drain': { path: '/api/internal/outbox/drain', when: 'frequent' },
    'invites-purge': { path: '/api/internal/invites/purge', when: 'nightly', at: '17 4 * * *' },
  },
  workforce: {
    'outbox-drain': { path: '/api/internal/outbox/drain', when: 'frequent' },
  },
  calendar: {
    'outbox-drain': { path: '/api/internal/outbox/drain', when: 'frequent' },
    'occupancy-expire': { path: '/api/internal/occupancy/expire', when: 'frequent' },
  },
  marketplace: {
    'outbox-drain': { path: '/api/internal/outbox/drain', when: 'frequent' },
    'offers-expire': { path: '/api/internal/offers/expire', when: 'frequent' },
    'matches-retry': { path: '/api/internal/matches/retry', when: 'frequent' },
    'postings-expire': { path: '/api/internal/postings/expire', when: 'hourly' },
    'recommendations-refresh': { path: '/api/internal/recommendations/refresh', when: 'nightly', at: '30 3 * * *' },
  },
  payments: {
    'outbox-drain': { path: '/api/internal/outbox/drain', when: 'frequent' },
    'auto-confirm': { path: '/api/internal/payments/auto-confirm', when: 'hourly' },
    reconcile: { path: '/api/internal/reconcile', when: 'nightly', at: '45 4 * * *' },
  },
  notifications: {
    'deliveries-send': { path: '/api/internal/deliveries/send', when: 'frequent' },
  },
};

const HOURLY = '5 * * * *';

export function schedulesFor(app: App, env: Record<string, string | undefined>): NonNullable<VercelConfig['schedules']> {
  const freq = CADENCES[cadence(env.OUTBOX_DRAIN_SCHEDULE)];
  const out: NonNullable<VercelConfig['schedules']> = {};
  for (const [name, job] of Object.entries(JOBS[app])) {
    const schedule = job.when === 'frequent' ? freq : job.when === 'hourly' ? HOURLY : job.at!;
    // Nightly jobs run in restaurant time (no DST in Puerto Rico).
    const tz = job.when === 'nightly' ? { timezone: 'America/Puerto_Rico' } : {};
    out[name] = { schedule, path: job.path, requestMethod: 'GET', ...tz };
  }
  return out;
}

/** Build stays the default `next build` (postinstall runs `prisma generate`); migrations run in CI (docs/deploy.md). */
export function vercelConfig(app: App, env: Record<string, string | undefined>): VercelConfig {
  return {
    framework: 'nextjs',
    regions: [REGION],
    schedules: schedulesFor(app, env),
  };
}
