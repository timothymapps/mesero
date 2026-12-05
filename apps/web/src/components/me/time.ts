import { esPR } from '@mesero/ui/i18n';
import { plainSpaces } from 'components/gigs/format';

/** Puerto Rico has no DST, so a fixed zone keeps week boundaries stable. */
export const PR_TIME_ZONE = 'America/Puerto_Rico';

function parseYmd(ymd: string): [number, number, number] {
  const [y = 0, m = 1, d = 1] = ymd.split('-').map(Number);
  return [y, m, d];
}

/** Today's calendar date in Puerto Rico, as YYYY-MM-DD. */
export function todayInPr(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PR_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The Monday on or before the given YYYY-MM-DD date (Calendar's weekStart). */
export function weekStartMonday(ymd: string): string {
  const [y, m, d] = parseYmd(ymd);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const back = (dow + 6) % 7;
  return new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
}

/** "8 h 30 min" for a minute count. */
export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h} ${esPR.me.hours.hourUnit} ${m} ${esPR.me.hours.minuteUnit}`;
}

/** Date and time in Puerto Rico, for shift cards. */
export function formatPrDateTime(iso: string): string {
  return plainSpaces(
    new Date(iso).toLocaleString('es-PR', {
      timeZone: PR_TIME_ZONE,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }),
  );
}

/** Long date for a YYYY-MM-DD value, read as a calendar date (no timezone shift). */
export function formatWeekStart(ymd: string): string {
  const [y, m, d] = parseYmd(ymd);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-PR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
