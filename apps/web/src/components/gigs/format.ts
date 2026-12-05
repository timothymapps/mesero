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
  return plainSpaces(DAY_FORMAT.format(new Date(iso)));
}

// U+00A0 no-break space and U+202F narrow no-break space, written as code points so the source stays ASCII.
const IRREGULAR_SPACES = new RegExp(`[${String.fromCharCode(0x00a0, 0x202f)}]`, 'g');

/**
 * Node and browsers ship different ICU data: one puts a narrow no-break space (U+202F) or a no-break space before
 * "p. m.", the other a plain space. Rendering the same instant on the server and in the browser must give identical
 * text, or React reports a hydration mismatch, so every formatted value uses plain spaces.
 */
export function plainSpaces(text: string): string {
  return text.replace(IRREGULAR_SPACES, ' ');
}

/** "1:00 p.m." in Puerto Rico time. */
export function formatTime(iso: string): string {
  return plainSpaces(TIME_FORMAT.format(new Date(iso)));
}

/** "viernes, 5 de marzo, 1:00 p.m. – 5:00 p.m." */
export function formatWindow(startAt: string, endAt: string): string {
  return `${formatDay(startAt)}, ${formatTime(startAt)} – ${formatTime(endAt)}`;
}
