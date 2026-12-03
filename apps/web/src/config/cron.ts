// Scheduled jobs (read by vercel.ts at build time). Vercel Hobby allows only daily crons; Pro allows per-minute.
// OUTBOX_DRAIN_SCHEDULE: `daily` (default, Hobby) | `minute` (Pro). Anything else fails the build.
export const DRAIN_SCHEDULES = { daily: '7 5 * * *', minute: '* * * * *' } as const;

export function drainSchedule(value: string | undefined): string {
  const key = (value ?? 'daily').trim().toLowerCase() || 'daily';
  if (!(key in DRAIN_SCHEDULES)) {
    throw new Error(`OUTBOX_DRAIN_SCHEDULE must be "daily" or "minute" (got "${key}")`);
  }
  return DRAIN_SCHEDULES[key as keyof typeof DRAIN_SCHEDULES];
}

export function crons(env: Record<string, string | undefined>) {
  return [
    { path: '/api/internal/invites/purge', schedule: '17 4 * * *' },
    { path: '/api/internal/outbox/drain', schedule: drainSchedule(env.OUTBOX_DRAIN_SCHEDULE) },
  ];
}
