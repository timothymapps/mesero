// Display helpers for gig cards (T608). Times are shown in Puerto Rico time, whatever the visitor's zone.
const PR_ZONE = 'America/Puerto_Rico';

const DAY_FORMAT = new Intl.DateTimeFormat('es-PR', { timeZone: PR_ZONE, weekday: 'long', day: 'numeric', month: 'long' });
const TIME_FORMAT = new Intl.DateTimeFormat('es-PR', { timeZone: PR_ZONE, hour: 'numeric', minute: '2-digit' });
const MONEY_FORMAT = new Intl.NumberFormat('es-PR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole cents as dollars: 1500 to "$15.00". */
export function formatMoney(cents: number): string {
  return `$${MONEY_FORMAT.format(cents / 100)}`;
}

/** "viernes, 5 de marzo" in Puerto Rico time. */
export function formatDay(iso: string): string {
  return DAY_FORMAT.format(new Date(iso));
}

/** "1:00 p.m." in Puerto Rico time. */
export function formatTime(iso: string): string {
  return TIME_FORMAT.format(new Date(iso));
}

/** "viernes, 5 de marzo, 1:00 p.m. – 5:00 p.m." */
export function formatWindow(startAt: string, endAt: string): string {
  return `${formatDay(startAt)}, ${formatTime(startAt)} – ${formatTime(endAt)}`;
}
