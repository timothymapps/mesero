// Lines for the "Fuera de tus preferencias" note on a recommended gig (T1306). The Marketplace only sends mismatch
// keys; the numbers come from the posting and the worker's own profile. Unknown keys are not rendered. Without the
// profile (or with a preference cleared since), each key falls back to its short label.
import { POSITION_LABELS, townName, type WorkerProfileDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { formatMoney, formatTime, plainSpaces } from 'components/gigs/format';
import type { RankedPostingDto } from './types';

export const MISMATCH = {
  position: 'matching.mismatch.position',
  town: 'matching.mismatch.town',
  rate: 'matching.mismatch.rate',
  shiftLength: 'matching.mismatch.shift_length',
  schedule: 'matching.mismatch.schedule',
  hoursCap: 'matching.mismatch.hours_cap',
} as const;

/** The worker preferences the lines quote. */
export type MismatchPrefs = Pick<
  WorkerProfileDto,
  'positions' | 'townCodes' | 'minHourlyCents' | 'minShiftMinutes' | 'maxShiftMinutes' | 'maxHoursPerWeek'
>;

const WEEKDAY = new Intl.DateTimeFormat('es-PR', { timeZone: 'America/Puerto_Rico', weekday: 'long' });

/** "10 h", "4 h 30 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "Domingo 11:00 a. m." in Puerto Rico time. */
function formatWhen(iso: string): string {
  const day = plainSpaces(WEEKDAY.format(new Date(iso)));
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${formatTime(iso)}`;
}

/** Short label for a mismatch key, or null for a key this build does not know. */
export function mismatchLabel(key: string): string | null {
  const labels: Record<string, string> = esPR.recommend.mismatches;
  return Object.prototype.hasOwnProperty.call(labels, key) ? (labels[key] ?? null) : null;
}

function lineFor(key: string, posting: RankedPostingDto, prefs: MismatchPrefs): string | null {
  const lines = esPR.recommend.mismatchLines;
  const minutes = Math.round((Date.parse(posting.endAt) - Date.parse(posting.startAt)) / 60_000);
  switch (key) {
    case MISMATCH.position:
      return lines.position(POSITION_LABELS[posting.positionCode]);
    case MISMATCH.town:
      return lines.town(townName(posting.restaurant.townCode) ?? posting.restaurant.townCode);
    case MISMATCH.rate:
      return prefs.minHourlyCents === null ? null : lines.rate(formatMoney(posting.hourlyRateCents), formatMoney(prefs.minHourlyCents));
    case MISMATCH.shiftLength:
      if (prefs.maxShiftMinutes !== null && minutes > prefs.maxShiftMinutes) {
        return lines.shiftTooLong(formatDuration(minutes), formatDuration(prefs.maxShiftMinutes));
      }
      if (prefs.minShiftMinutes !== null && minutes < prefs.minShiftMinutes) {
        return lines.shiftTooShort(formatDuration(minutes), formatDuration(prefs.minShiftMinutes));
      }
      return null;
    case MISMATCH.schedule:
      return lines.schedule(formatWhen(posting.startAt));
    case MISMATCH.hoursCap:
      return prefs.maxHoursPerWeek === null ? null : lines.hoursCap(formatDuration(minutes), formatDuration(prefs.maxHoursPerWeek * 60));
    default:
      return null;
  }
}

/** One short line per mismatch of `posting`, in the order the Marketplace sent them. */
export function mismatchLines(posting: RankedPostingDto, prefs: MismatchPrefs | null): string[] {
  const out: string[] = [];
  for (const key of posting.mismatches) {
    const label = mismatchLabel(key);
    if (label === null) continue;
    out.push((prefs && lineFor(key, posting, prefs)) ?? label);
  }
  return out;
}
