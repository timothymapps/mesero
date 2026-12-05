// Find-staff query string <-> Marketplace search input (T604). Pure: no Next or server imports, so it is unit-testable.
// Times are typed in the restaurant zone (America/Puerto_Rico, UTC-4, no DST) and sent as UTC instants.
import { CuisineType, MUNICIPIOS, POSITION_LABELS } from '@mesero/contracts';
import { zonedMidnightIso } from 'components/schedule/gaps/zone';

export type SearchParamsLike = Record<string, string | string[] | undefined>;

/** The filter fields as the user typed them (strings, trimmed). Also what the form re-renders with. */
export interface FilterValues {
  positionCode: string;
  townCode: string;
  minRating: string;
  q: string;
  /** "Tipo de cocina" (T1703): one code, or ''. */
  cuisine: string;
  day: string;
  start: string;
  end: string;
}

/** Input for the Marketplace search (without the restaurant and cursor, which the page adds). */
export interface FindStaffQuery {
  positionCode?: string;
  townCode?: string;
  minRating?: number;
  q?: string;
  /** Workers whose profile lists this cuisine (T1703). */
  cuisineType?: CuisineType;
  from?: string;
  to?: string;
}

export type ParsedFilters = { ok: true; values: FilterValues; query: FindStaffQuery } | { ok: false; values: FilterValues };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TOWN_CODES: ReadonlySet<string> = new Set(MUNICIPIOS.map((m) => m.code));
const POSITION_CODES: ReadonlySet<string> = new Set(Object.keys(POSITION_LABELS));
const CUISINE_CODES: ReadonlySet<string> = new Set(CuisineType.options);
const MINUTE_MS = 60_000;

/** The value of a single search param (the first one when repeated), trimmed; '' when absent. */
export function firstParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
  return raw.trim();
}

export function readFilterValues(sp: SearchParamsLike): FilterValues {
  return {
    positionCode: firstParam(sp.positionCode),
    townCode: firstParam(sp.townCode),
    minRating: firstParam(sp.minRating),
    q: firstParam(sp.q),
    cuisine: firstParam(sp.cuisine),
    day: firstParam(sp.day),
    start: firstParam(sp.start),
    end: firstParam(sp.end),
  };
}

function isRealDay(day: string): boolean {
  const m = DAY.exec(day);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function minutesOf(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * The UTC instant of a restaurant-local day and time. Puerto Rico has no DST, so local midnight plus the minutes
 * is the right instant.
 */
export function zonedInstantIso(day: string, hhmm: string): string {
  return new Date(Date.parse(zonedMidnightIso(day)) + minutesOf(hhmm) * MINUTE_MS).toISOString();
}

/**
 * Turns the typed filters into a search input, or reports them as invalid (the page shows the filter message and
 * does not call the service). Availability needs all of day, start and end, with end after start on that day.
 */
export function parseFilters(values: FilterValues): ParsedFilters {
  const query: FindStaffQuery = {};
  let valid = true;

  if (values.positionCode) {
    if (POSITION_CODES.has(values.positionCode)) query.positionCode = values.positionCode;
    else valid = false;
  }
  if (values.townCode) {
    if (TOWN_CODES.has(values.townCode)) query.townCode = values.townCode;
    else valid = false;
  }
  if (values.minRating) {
    if (/^[1-5]$/.test(values.minRating)) query.minRating = Number(values.minRating);
    else valid = false;
  }
  if (values.q) query.q = values.q;
  if (values.cuisine) {
    if (CUISINE_CODES.has(values.cuisine)) query.cuisineType = values.cuisine as CuisineType;
    else valid = false;
  }

  const timed = [values.day, values.start, values.end].filter((v) => v !== '').length;
  if (timed > 0) {
    const complete =
      timed === 3 && isRealDay(values.day) && TIME.test(values.start) && TIME.test(values.end) && minutesOf(values.end) > minutesOf(values.start);
    if (complete) {
      query.from = zonedInstantIso(values.day, values.start);
      query.to = zonedInstantIso(values.day, values.end);
    } else {
      valid = false;
    }
  }

  return valid ? { ok: true, values, query } : { ok: false, values };
}

/** The page's own URL for the filters, with `cursor` appended when there is a next page. */
export function hrefWithCursor(basePath: string, values: FilterValues, cursor: string): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== '') params.set(key, value);
  }
  params.set('cursor', cursor);
  return `${basePath}?${params.toString()}`;
}

/** Every town, alphabetical by name, for the town filter. */
export function townOptions(): { code: string; name: string }[] {
  return [...MUNICIPIOS].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
