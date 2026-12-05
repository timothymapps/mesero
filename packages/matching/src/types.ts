// Inputs of the matching engine. Plain data, already loaded by the caller (Marketplace): this package never does
// I/O, never reads the clock (the caller passes `now`) and never sees contact data.

export type TipPolicy = 'POOLED' | 'INDIVIDUAL' | 'NONE';
export type TimeBand = 'MORNING' | 'LUNCH' | 'AFTERNOON' | 'DINNER' | 'LATE';
export type MatchMode = 'FILL_GAPS' | 'PREFERENCES';

export interface Range {
  /** ISO 8601 with offset. Half-open [startAt, endAt). */
  startAt: string;
  endAt: string;
}

export interface BusyRange extends Range {
  /** Only WORK blocks count for the rest gap; every block counts for overlap. */
  kind: 'WORK' | 'OTHER';
}

/** The open gap (a Posting) being matched. */
export interface Gap {
  postingId: string;
  restaurantId: string;
  positionCode: string;
  townCode: string;
  startAt: string;
  endAt: string;
  hourlyRateCents: number;
  tipPolicy: TipPolicy;
  /** Restaurant rating (Marketplace aggregate), for the worker side. */
  restaurantRatingAvg: number | null;
  restaurantRatingCount: number;
  /** The restaurant's cuisine codes (T1703). Absent or empty = none known; never a filter, only a soft plus. */
  cuisineTypes?: readonly string[];
}

/** A worker's profile and preferences (WorkerProfile). */
export interface WorkerPrefs {
  userId: string;
  positions: readonly string[];
  /** Empty = no town preference (any town). */
  townCodes: readonly string[];
  /** 0=Mon..6=Sun in the restaurant zone. Empty = no preference. */
  preferredDays: readonly number[];
  /** Empty = no preference. */
  preferredBands: readonly TimeBand[];
  maxHoursPerWeek: number | null;
  minHourlyCents: number | null;
  minShiftMinutes: number | null;
  maxShiftMinutes: number | null;
  /** Tip policies the worker prefers. Empty or absent = no preference. */
  preferredTipPolicies?: readonly TipPolicy[];
  /** The worker's "Tipos de cocina que conoces" (T1703). Absent or empty = none listed; never a filter. */
  cuisineTypes?: readonly string[];
  ratingAvg: number | null;
  ratingCount: number;
}

/** Everything about one worker × gap pair that comes from other services or history. */
export interface PairFacts {
  /**
   * The worker's free windows covering the gap's day(s), or null when unknown (not shared with this restaurant).
   * Unknown availability never passes the hard filter.
   */
  availability: readonly Range[] | null;
  /** Busy time of the worker, any restaurant. WORK = shifts and live reservations; OTHER = imported busy time. */
  busy: readonly BusyRange[];
  /** Minutes already scheduled for the worker in the gap's week (restaurant zone, Monday 00:00), all restaurants. */
  scheduledMinutesThatWeek: number;
  /** A block exists between this worker and this restaurant, in either direction. */
  blocked: boolean;
  /** Completed shifts of the worker in the gap's position (any restaurant). */
  positionExperience?: number;
  /** Share of the worker's confirmed matches that were completed (0..1), or null with no history. */
  reliability?: number | null;
}

export interface Candidate {
  gap: Gap;
  worker: WorkerPrefs;
  facts: PairFacts;
}

export type HardFilterKey =
  | 'blocked'
  | 'position'
  | 'town'
  | 'rate_below_minimum'
  | 'shift_length'
  | 'availability'
  | 'occupied'
  | 'rest_gap'
  | 'hours_cap';

export type FilterResult = { ok: true } | { ok: false; failed: HardFilterKey };

/**
 * Worker side (PREFERENCES, T1306): only these rules still hide a gap. Every other hard filter is a worker
 * preference and becomes a mismatch instead (MISMATCHES in engine.ts).
 */
export type WorkerHardKey = Extract<HardFilterKey, 'blocked' | 'occupied' | 'rest_gap'>;

export type PreferenceResult<K extends string = string> = { ok: true; mismatches: K[] } | { ok: false; failed: WorkerHardKey };

export interface Scored {
  score: number;
  reasons: string[];
}

export interface Ranked<T extends Candidate = Candidate> {
  candidate: T;
  score: number;
  restaurantScore: number;
  workerScore: number;
  /** Dictionary keys (REASONS); never free text. At least one per item. */
  reasons: string[];
  /**
   * Worker preferences this gap misses (MISMATCHES keys, fixed order). Always empty in FILL_GAPS, where a miss
   * hides the candidate; in PREFERENCES the gap is kept and flagged.
   */
  mismatches: string[];
}
