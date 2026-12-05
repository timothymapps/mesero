// @mesero/matching (T605): pure matching functions for Marketplace recommendations. No I/O, no clock, no contact data.
export {
  DEFAULT_CONFIG,
  MISMATCHES,
  REASONS,
  CUISINE_REASONS,
  CUISINE_REASON_PREFIX,
  bandOf,
  covers,
  hardFilter,
  localDayHour,
  preferenceCheck,
  rank,
  restaurantScore,
  sharedCuisine,
  workerScore,
} from './engine';
export type { MatchingConfig, MismatchKey, ReasonKey } from './engine';
export type * from './types';
