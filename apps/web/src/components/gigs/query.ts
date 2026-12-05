// Gig board filters <-> Marketplace query (T608). Pure: no Next or server imports, so it is unit-testable.
// The date is a Puerto Rico day (UTC-4, no DST): its start is 00:00 PR (04:00Z) and its end is the next day's 00:00 PR.
import {
  CuisineType,
  MUNICIPIOS,
  POSITION_LABELS,
  TipPolicy,
  type GigsQuery,
  type PositionCode,
  type TipPolicy as TipPolicyValue,
} from '@mesero/contracts';

export type GigSearchParams = Record<string, string | string[] | undefined>;

/** The filters as shown in the form. Invalid values are cleared to ''. */
export interface GigFilterValues {
  town: string;
  position: string;
  date: string;
  minRate: string;
  tips: string;
  /** "Tipo de cocina" (T1703): one code, or ''. */
  cuisine: string;
}

export interface ParsedGigFilters {
  values: GigFilterValues;
  /** Only the filters that are set. Tip policy is not a Marketplace filter; the page applies it. */
  query: GigsQuery;
  tipPolicy?: TipPolicyValue;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const RATE = /^\d{1,6}(\.\d{1,2})?$/;
const PR_OFFSET_HOURS = 4;
const TOWN_CODES: ReadonlySet<string> = new Set(MUNICIPIOS.map((m) => m.code));
const POSITION_CODES: ReadonlySet<string> = new Set(Object.keys(POSITION_LABELS));
const TIP_POLICIES: ReadonlySet<string> = new Set(TipPolicy.options);
const CUISINE_CODES: ReadonlySet<string> = new Set(CuisineType.options);

/** The value of a single search param (the first one when repeated), trimmed; '' when absent. */
export function firstParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
  return raw.trim();
}

function utcDayStart(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d, PR_OFFSET_HOURS));
}

/** The Puerto Rico day as its [start, end) UTC instants, or undefined when the text is not a real day. */
export function puertoRicoDayRange(day: string): { from: string; to: string } | undefined {
  const m = DAY.exec(day);
  if (!m) return undefined;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return undefined;
  return {
    from: utcDayStart(y, mo, d).toISOString(),
    to: utcDayStart(y, mo, d + 1).toISOString(),
  };
}

/** "15" or "15.5" or "15.50" dollars to whole cents, or undefined when it is not a plain amount. */
export function dollarsToCents(text: string): number | undefined {
  if (!RATE.test(text)) return undefined;
  return Math.round(Number(text) * 100);
}

/**
 * Reads the board's search params. Anything invalid is ignored: it is treated as unset and cleared in `values`, so
 * the form never shows a value that was not applied.
 */
export function parseGigFilters(sp: GigSearchParams): ParsedGigFilters {
  const query: GigsQuery = {};
  const values: GigFilterValues = { town: '', position: '', date: '', minRate: '', tips: '', cuisine: '' };
  let tipPolicy: TipPolicyValue | undefined;

  const town = firstParam(sp.town);
  if (TOWN_CODES.has(town)) {
    query.townCode = town as GigsQuery['townCode'];
    values.town = town;
  }

  const position = firstParam(sp.position);
  if (POSITION_CODES.has(position)) {
    query.positionCode = position as PositionCode;
    values.position = position;
  }

  const date = firstParam(sp.date);
  const range = puertoRicoDayRange(date);
  if (range) {
    query.from = range.from;
    query.to = range.to;
    values.date = date;
  }

  const minRate = firstParam(sp.minRate);
  const cents = dollarsToCents(minRate);
  if (cents !== undefined) {
    query.minRateCents = cents;
    values.minRate = minRate;
  }

  const tips = firstParam(sp.tips);
  if (TIP_POLICIES.has(tips)) {
    tipPolicy = tips as TipPolicyValue;
    values.tips = tips;
  }

  const cuisine = firstParam(sp.cuisine);
  if (CUISINE_CODES.has(cuisine)) {
    query.cuisineType = cuisine as CuisineType;
    values.cuisine = cuisine;
  }

  return { values, query, tipPolicy };
}

/** Every town, alphabetical by name, for the town filter. */
export function townOptions(): { code: string; name: string }[] {
  return [...MUNICIPIOS].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export const POSITION_OPTIONS = Object.keys(POSITION_LABELS) as PositionCode[];
/** The cuisine codes for the "Tipo de cocina" select (T1703). */
export const CUISINE_OPTIONS = CuisineType.options;
