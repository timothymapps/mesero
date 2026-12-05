// Matching engine (T605). Pure functions: hardFilter → restaurantScore / workerScore → rank.
//
// Hard filters run in this fixed order and stop at the first failure (cheapest and most decisive first):
//   1. blocked             a block exists between the worker and the restaurant, either direction
//   2. position            the gap's position is one of the worker's positions
//   3. town                the gap's town is in the worker's towns (an empty list means "any town")
//   4. rate_below_minimum  posting.hourlyRateCents >= worker.minHourlyCents (when the worker set one)
//   5. shift_length        gap length within the worker's min/max shift minutes (each bound optional)
//   6. availability        the worker's known free windows cover the whole gap (unknown = fails)
//   7. occupied            no busy block of the worker overlaps the gap (half-open ranges)
//   8. rest_gap            at least `restMinutes` between the gap and any WORK block before or after it
//   9. hours_cap           minutes already scheduled that week + gap minutes <= maxHoursPerWeek × 60
// Scores are in [0, 1]. `rank` combines them with the mode's weights, drops candidates failing any hard filter,
// and orders by score desc, then by a stable id (postingId, then userId) so equal input gives equal output.
//
// Worker side (PREFERENCES, T1306): a gap is never hidden because it misses a worker preference. Only `blocked`,
// `occupied` and `rest_gap` still hide it (`preferenceCheck`); position, town, rate, shift length, availability and
// the weekly hours cap become `mismatches` and the gap is shown flagged. Ordering there: gaps with no mismatch first
// (score desc), then flagged gaps by fewest mismatches, then score. FILL_GAPS (owner side) keeps every hard filter.
//
// Cuisine (T1703): a shared cuisine between the restaurant and the worker is a soft plus only. It adds `cuisineBump`
// to both scores and one reason line (CUISINE_REASONS); it is never a hard filter and never a mismatch.
import type {
  BusyRange,
  Candidate,
  FilterResult,
  Gap,
  MatchMode,
  PairFacts,
  PreferenceResult,
  Range,
  Ranked,
  Scored,
  TimeBand,
  WorkerPrefs,
} from './types';

export interface MatchingConfig {
  timezone: string;
  restMinutes: number;
  weights: Record<MatchMode, { restaurant: number; worker: number }>;
  /** A gap starting within this many hours is fully urgent; urgency falls linearly to 0 at `urgencyHorizonHours`. */
  urgentWithinHours: number;
  urgencyHorizonHours: number;
  /** Bayesian prior for ratings: `ratingPriorCount` virtual ratings of `ratingPriorAvg`. */
  ratingPriorAvg: number;
  ratingPriorCount: number;
  /** Rate this far above the worker's minimum (as a fraction) scores 1. */
  rateHeadroomForFullScore: number;
  /** Completed shifts in the position that score 1 for experience. */
  experienceForFullScore: number;
  /**
   * Added to each side's score (before the clamp to [0, 1]) when the worker and the restaurant share a cuisine (T1703).
   * A soft plus only: it breaks ties and nudges order, and never hides a gap or adds a mismatch. The two side bumps
   * carry the mode's weights, which sum to 1, so a shared cuisine adds exactly cuisineBump to the combined score in
   * either mode (0.02). That is a fifth of one preferred day or band (0.1 of the combined score in PREFERENCES), and a
   * tenth of a star-rating gap between a 4.8 worker and an unrated one (about 0.024 in FILL_GAPS), so a clearly
   * better fit still wins; the tests pin both cases.
   */
  cuisineBump: number;
}

export const DEFAULT_CONFIG: MatchingConfig = Object.freeze({
  timezone: 'America/Puerto_Rico',
  restMinutes: 8 * 60,
  weights: Object.freeze({
    FILL_GAPS: Object.freeze({ restaurant: 0.7, worker: 0.3 }),
    PREFERENCES: Object.freeze({ restaurant: 0.3, worker: 0.7 }),
  }),
  urgentWithinHours: 24,
  urgencyHorizonHours: 14 * 24,
  ratingPriorAvg: 3.5,
  ratingPriorCount: 5,
  rateHeadroomForFullScore: 0.5,
  experienceForFullScore: 10,
  cuisineBump: 0.02,
}) as MatchingConfig;

/** Reason dictionary keys. UI text lives in the es-PR dictionary under the same keys. */
export const REASONS = {
  available: 'matching.reason.available',
  urgent: 'matching.reason.urgent',
  topRated: 'matching.reason.top_rated',
  reliable: 'matching.reason.reliable',
  experienced: 'matching.reason.experienced',
  preferredDay: 'matching.reason.preferred_day',
  preferredBand: 'matching.reason.preferred_band',
  rateAboveMinimum: 'matching.reason.rate_above_minimum',
  tipPolicyPreferred: 'matching.reason.tip_policy_preferred',
  preferredTown: 'matching.reason.preferred_town',
  wellRatedRestaurant: 'matching.reason.well_rated_restaurant',
} as const;
export type ReasonKey = (typeof REASONS)[keyof typeof REASONS];

/**
 * Shared-cuisine reasons (T1703). The key names the cuisine, so the text can name it: `cuisine_worker.<CODE>` is the
 * worker's line ("Comida criolla, como tu experiencia", shown on the worker side), `cuisine_restaurant.<CODE>` the
 * owner's ("Conoce comida criolla", shown on the owner side). A ranking shows only the line of its own side.
 */
export const CUISINE_REASON_PREFIX = {
  worker: 'matching.reason.cuisine_worker.',
  restaurant: 'matching.reason.cuisine_restaurant.',
} as const;
export const CUISINE_REASONS = {
  worker: (code: string): string => `${CUISINE_REASON_PREFIX.worker}${code}`,
  restaurant: (code: string): string => `${CUISINE_REASON_PREFIX.restaurant}${code}`,
} as const;

/**
 * The first cuisine of the worker's list (their order) that the restaurant also lists, or null when they share none
 * or either list is empty or absent. Both sides name this same cuisine for a pair.
 */
export function sharedCuisine(restaurant: readonly string[] | undefined, worker: readonly string[] | undefined): string | null {
  if (!restaurant?.length || !worker?.length) return null;
  return worker.find((code) => restaurant.includes(code)) ?? null;
}

/**
 * Worker preferences a gap can miss on the worker side (T1306), in the order they are reported. UI text lives in
 * the es-PR dictionary under the same keys.
 */
export const MISMATCHES = {
  position: 'matching.mismatch.position',
  town: 'matching.mismatch.town',
  rate: 'matching.mismatch.rate',
  shiftLength: 'matching.mismatch.shift_length',
  schedule: 'matching.mismatch.schedule',
  hoursCap: 'matching.mismatch.hours_cap',
} as const;
export type MismatchKey = (typeof MISMATCHES)[keyof typeof MISMATCHES];

const MINUTE = 60_000;

function ms(iso: string): number {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new RangeError(`invalid timestamp: ${iso}`);
  return t;
}

function minutesOf(r: Range): number {
  return Math.floor((ms(r.endAt) - ms(r.startAt)) / MINUTE);
}

function overlaps(a: Range, b: Range): boolean {
  return ms(a.startAt) < ms(b.endAt) && ms(b.startAt) < ms(a.endAt);
}

/** True when the union of `windows` covers [gap.startAt, gap.endAt). */
export function covers(windows: readonly Range[], gap: Range): boolean {
  const start = ms(gap.startAt);
  const end = ms(gap.endAt);
  const sorted = windows
    .map((w) => [ms(w.startAt), ms(w.endAt)] as const)
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let reached = start;
  for (const [s, e] of sorted) {
    if (s > reached) break;
    if (e > reached) reached = e;
    if (reached >= end) return true;
  }
  return reached >= end;
}

/** Gap in minutes between two non-overlapping ranges. */
function distanceMinutes(a: Range, b: Range): number {
  const d = Math.max(ms(b.startAt) - ms(a.endAt), ms(a.startAt) - ms(b.endAt));
  return d / MINUTE;
}

const WEEKDAY: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Weekday (0=Mon..6=Sun) and hour of an instant in `timezone`. */
export function localDayHour(iso: string, timezone: string): { weekday: number; hour: number } {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
    formatters.set(timezone, f);
  }
  const parts = f.formatToParts(new Date(ms(iso)));
  const weekday = WEEKDAY[parts.find((p) => p.type === 'weekday')?.value ?? ''];
  const hour = Number(parts.find((p) => p.type === 'hour')?.value);
  if (weekday === undefined || Number.isNaN(hour)) throw new RangeError('could not resolve local time');
  return { weekday, hour };
}

/** Band of a local start hour: MORNING 05–11, LUNCH 11–14, AFTERNOON 14–17, DINNER 17–22, LATE 22–05. */
export function bandOf(hour: number): TimeBand {
  if (hour >= 5 && hour < 11) return 'MORNING';
  if (hour >= 11 && hour < 14) return 'LUNCH';
  if (hour >= 14 && hour < 17) return 'AFTERNOON';
  if (hour >= 17 && hour < 22) return 'DINNER';
  return 'LATE';
}

export function hardFilter(gap: Gap, worker: WorkerPrefs, facts: PairFacts, config: MatchingConfig = DEFAULT_CONFIG): FilterResult {
  if (facts.blocked) return { ok: false, failed: 'blocked' };
  if (!worker.positions.includes(gap.positionCode)) return { ok: false, failed: 'position' };
  if (worker.townCodes.length > 0 && !worker.townCodes.includes(gap.townCode)) return { ok: false, failed: 'town' };
  if (worker.minHourlyCents !== null && gap.hourlyRateCents < worker.minHourlyCents) {
    return { ok: false, failed: 'rate_below_minimum' };
  }
  const length = minutesOf(gap);
  if ((worker.minShiftMinutes !== null && length < worker.minShiftMinutes) || (worker.maxShiftMinutes !== null && length > worker.maxShiftMinutes)) {
    return { ok: false, failed: 'shift_length' };
  }
  if (facts.availability === null || !covers(facts.availability, gap)) return { ok: false, failed: 'availability' };
  if (facts.busy.some((b) => overlaps(b, gap))) return { ok: false, failed: 'occupied' };
  if (facts.busy.some((b: BusyRange) => b.kind === 'WORK' && distanceMinutes(b, gap) < config.restMinutes)) {
    return { ok: false, failed: 'rest_gap' };
  }
  if (worker.maxHoursPerWeek !== null && facts.scheduledMinutesThatWeek + length > worker.maxHoursPerWeek * 60) {
    return { ok: false, failed: 'hours_cap' };
  }
  return { ok: true };
}

/**
 * Worker side (PREFERENCES): hides the gap only when the worker cannot take it (blocked either way, busy at that
 * time, or too close to other work for the rest gap). Every preference the gap misses is listed instead, in
 * MISMATCHES order. Unknown availability counts as a `schedule` mismatch, not a hidden gap.
 */
export function preferenceCheck(
  gap: Gap,
  worker: WorkerPrefs,
  facts: PairFacts,
  config: MatchingConfig = DEFAULT_CONFIG,
): PreferenceResult<MismatchKey> {
  if (facts.blocked) return { ok: false, failed: 'blocked' };
  if (facts.busy.some((b) => overlaps(b, gap))) return { ok: false, failed: 'occupied' };
  if (facts.busy.some((b: BusyRange) => b.kind === 'WORK' && distanceMinutes(b, gap) < config.restMinutes)) {
    return { ok: false, failed: 'rest_gap' };
  }
  const length = minutesOf(gap);
  const mismatches: MismatchKey[] = [];
  if (!worker.positions.includes(gap.positionCode)) mismatches.push(MISMATCHES.position);
  if (worker.townCodes.length > 0 && !worker.townCodes.includes(gap.townCode)) mismatches.push(MISMATCHES.town);
  if (worker.minHourlyCents !== null && gap.hourlyRateCents < worker.minHourlyCents) mismatches.push(MISMATCHES.rate);
  if ((worker.minShiftMinutes !== null && length < worker.minShiftMinutes) || (worker.maxShiftMinutes !== null && length > worker.maxShiftMinutes)) {
    mismatches.push(MISMATCHES.shiftLength);
  }
  if (facts.availability === null || !covers(facts.availability, gap)) mismatches.push(MISMATCHES.schedule);
  if (worker.maxHoursPerWeek !== null && facts.scheduledMinutesThatWeek + length > worker.maxHoursPerWeek * 60) {
    mismatches.push(MISMATCHES.hoursCap);
  }
  return { ok: true, mismatches };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Rating shrunk toward the prior, mapped from 1..5 to 0..1. */
function ratingScore(avg: number | null, count: number, config: MatchingConfig): number {
  const n = Math.max(0, count);
  const mean = avg === null || n === 0 ? config.ratingPriorAvg : (avg * n + config.ratingPriorAvg * config.ratingPriorCount) / (n + config.ratingPriorCount);
  return clamp01((mean - 1) / 4);
}

/** How much the restaurant wants this worker for this gap. */
export function restaurantScore(gap: Gap, worker: WorkerPrefs, facts: PairFacts, now: Date, config: MatchingConfig = DEFAULT_CONFIG): Scored {
  const reasons: string[] = [];
  const hoursToStart = (ms(gap.startAt) - now.getTime()) / 3_600_000;
  const urgency =
    hoursToStart <= config.urgentWithinHours
      ? 1
      : clamp01(1 - (hoursToStart - config.urgentWithinHours) / (config.urgencyHorizonHours - config.urgentWithinHours));
  if (urgency >= 1) reasons.push(REASONS.urgent);

  const rating = ratingScore(worker.ratingAvg, worker.ratingCount, config);
  if (worker.ratingAvg !== null && worker.ratingAvg >= 4.5 && worker.ratingCount >= 3) reasons.push(REASONS.topRated);

  const reliability = facts.reliability ?? null;
  const reliabilityScore = reliability === null ? 0.5 : clamp01(reliability);
  if (reliability !== null && reliability >= 0.95) reasons.push(REASONS.reliable);

  const experience = clamp01((facts.positionExperience ?? 0) / config.experienceForFullScore);
  if ((facts.positionExperience ?? 0) >= 3) reasons.push(REASONS.experienced);

  const shared = sharedCuisine(gap.cuisineTypes, worker.cuisineTypes);
  if (shared !== null) reasons.push(CUISINE_REASONS.restaurant(shared));

  const score = 0.35 * urgency + 0.25 * rating + 0.2 * reliabilityScore + 0.2 * experience + (shared === null ? 0 : config.cuisineBump);
  return { score: clamp01(score), reasons };
}

/** How much the worker wants this gap. */
export function workerScore(gap: Gap, worker: WorkerPrefs, config: MatchingConfig = DEFAULT_CONFIG): Scored {
  const reasons: string[] = [];
  const { weekday, hour } = localDayHour(gap.startAt, config.timezone);

  const dayFit = worker.preferredDays.length === 0 ? 0.5 : worker.preferredDays.includes(weekday) ? 1 : 0;
  if (dayFit === 1) reasons.push(REASONS.preferredDay);
  const band = bandOf(hour);
  const bandFit = worker.preferredBands.length === 0 ? 0.5 : worker.preferredBands.includes(band) ? 1 : 0;
  if (bandFit === 1) reasons.push(REASONS.preferredBand);
  const preference = (dayFit + bandFit) / 2;

  let rate = 0.5;
  if (worker.minHourlyCents !== null && worker.minHourlyCents > 0) {
    const headroom = (gap.hourlyRateCents - worker.minHourlyCents) / worker.minHourlyCents;
    rate = clamp01(headroom / config.rateHeadroomForFullScore);
    if (headroom >= 0.1) reasons.push(REASONS.rateAboveMinimum);
  }

  const tips = worker.preferredTipPolicies ?? [];
  const tipFit = tips.length === 0 ? 0.5 : tips.includes(gap.tipPolicy) ? 1 : 0;
  if (tipFit === 1) reasons.push(REASONS.tipPolicyPreferred);

  // Towns are an unordered set (no home town, no coordinates): a listed town is a full fit, no preference is neutral.
  const town = worker.townCodes.length === 0 ? 0.5 : worker.townCodes.includes(gap.townCode) ? 1 : 0;
  if (town === 1) reasons.push(REASONS.preferredTown);

  const restaurant = ratingScore(gap.restaurantRatingAvg, gap.restaurantRatingCount, config);
  if (gap.restaurantRatingAvg !== null && gap.restaurantRatingAvg >= 4.5 && gap.restaurantRatingCount >= 3) {
    reasons.push(REASONS.wellRatedRestaurant);
  }

  const shared = sharedCuisine(gap.cuisineTypes, worker.cuisineTypes);
  if (shared !== null) reasons.push(CUISINE_REASONS.worker(shared));

  const score =
    0.3 * preference + 0.3 * rate + 0.1 * tipFit + 0.15 * town + 0.15 * restaurant + (shared === null ? 0 : config.cuisineBump);
  return { score: clamp01(score), reasons };
}

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

const isCuisineReason = (key: string) => key.startsWith(CUISINE_REASON_PREFIX.worker) || key.startsWith(CUISINE_REASON_PREFIX.restaurant);

/**
 * Drops candidates that fail any hard filter, scores the rest and orders them (score desc, then postingId, then
 * userId). Every item carries at least the `available` reason. Pure: same input and `now` → same output.
 * PREFERENCES uses `preferenceCheck` instead: preference misses are kept and listed in `mismatches`, and items with
 * fewer mismatches come first (none before any), then score.
 */
export function rank<T extends Candidate>(
  candidates: readonly T[],
  mode: MatchMode,
  now: Date,
  config: MatchingConfig = DEFAULT_CONFIG,
): Ranked<T>[] {
  const w = config.weights[mode];
  const out: Ranked<T>[] = [];
  for (const c of candidates) {
    let mismatches: string[] = [];
    if (mode === 'PREFERENCES') {
      const check = preferenceCheck(c.gap, c.worker, c.facts, config);
      if (!check.ok) continue;
      mismatches = check.mismatches;
    } else if (!hardFilter(c.gap, c.worker, c.facts, config).ok) continue;
    const r = restaurantScore(c.gap, c.worker, c.facts, now, config);
    const k = workerScore(c.gap, c.worker, config);
    const score = round6(w.restaurant * r.score + w.worker * k.score);
    const primary = mode === 'FILL_GAPS' ? [...r.reasons, ...k.reasons] : [...k.reasons, ...r.reasons];
    // Each side's cuisine line is voiced to the reader of that ranking only ("como tu experiencia" is the worker's).
    const ownVoice = mode === 'FILL_GAPS' ? CUISINE_REASON_PREFIX.restaurant : CUISINE_REASON_PREFIX.worker;
    const voiced = primary.filter((key) => !isCuisineReason(key) || key.startsWith(ownVoice));
    out.push({
      candidate: c,
      score,
      restaurantScore: round6(r.score),
      workerScore: round6(k.score),
      reasons: [REASONS.available, ...new Set(voiced)],
      mismatches,
    });
  }
  return out.sort(
    (a, b) =>
      a.mismatches.length - b.mismatches.length ||
      b.score - a.score ||
      cmp(a.candidate.gap.postingId, b.candidate.gap.postingId) ||
      cmp(a.candidate.worker.userId, b.candidate.worker.userId),
  );
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
