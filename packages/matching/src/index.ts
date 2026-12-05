// @mesero/matching (T605): pure matching functions for Marketplace recommendations. No I/O, no clock, no contact data.
export {
  DEFAULT_CONFIG,
  MISMATCHES,
  REASONS,
  bandOf,
  covers,
  hardFilter,
  localDayHour,
  preferenceCheck,
  rank,
  restaurantScore,
  workerScore,
} from './engine';
export type { MatchingConfig, MismatchKey, ReasonKey } from './engine';
export type * from './types';
