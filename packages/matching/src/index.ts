// @mesero/matching (T605): pure matching functions for Marketplace recommendations. No I/O, no clock, no contact data.
export { DEFAULT_CONFIG, REASONS, bandOf, covers, hardFilter, localDayHour, rank, restaurantScore, workerScore } from './engine';
export type { MatchingConfig, ReasonKey } from './engine';
export type * from './types';
