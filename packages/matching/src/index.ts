// @mesero/matching (T605): pure matching functions for Marketplace recommendations and, since T1601, staff suggestions
// for a schedule slot (`rankStaff`). No I/O, no clock, no contact data.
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
export { DEFAULT_STAFF_CONFIG, STAFF_WEIGHTS, rankStaff, staffHardCheck, staffScore } from './staff';
export type { RankedStaff, StaffCandidate, StaffHardKey, StaffRankConfig, StaffRanking, StaffReason, StaffSchedulePrefs, StaffSlot } from './staff';
export { planWeek } from './week';
export type { WeekPlan, WeekPlanInput, WeekProposal, WeekShift } from './week';
export type * from './types';
