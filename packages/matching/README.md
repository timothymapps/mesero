# @mesero/matching

Pure matching functions for Marketplace recommendations (T605). No I/O, no clock (`now` is passed in), no contact data.

- `hardFilter(gap, worker, facts)` → `{ ok: true }` or `{ ok: false, failed }`. Order (first failure wins):
  `blocked` → `position` → `town` (empty list = any) → `rate_below_minimum` (posting rate ≥ worker minimum) →
  `shift_length` → `availability` (unknown = fails) → `occupied` → `rest_gap` (WORK blocks only, 8 h default) → `hours_cap`.
- `preferenceCheck(gap, worker, facts)` (worker side, T1306) → `{ ok: false, failed }` only for `blocked`, `occupied`
  or `rest_gap`; otherwise `{ ok: true, mismatches }` listing the preferences the gap misses (`MISMATCHES`:
  `matching.mismatch.{position,town,rate,shift_length,schedule,hours_cap}`, in that order).
- `restaurantScore` (urgency 0.35, rating with a Bayesian prior 0.25, reliability 0.2, position experience 0.2) and
  `workerScore` (day/band preference 0.3, rate headroom over the minimum 0.3, tip-policy preference 0.1, town 0.15,
  restaurant rating 0.15). Both in [0, 1].
- `rank(candidates, mode, now)` drops hard-filter failures and orders by `restaurant·wR + worker·wW`
  (`FILL_GAPS` 0.7/0.3, `PREFERENCES` 0.3/0.7, in `DEFAULT_CONFIG`), ties by postingId then userId.
  Every item has `reasons` (dictionary keys from `REASONS`), always starting with `matching.reason.available`.
  `PREFERENCES` uses `preferenceCheck` instead of `hardFilter`: gaps outside the worker's preferences are kept with
  their `mismatches` and ordered after the ones that fit (fewest mismatches first, then score). In `FILL_GAPS`
  `mismatches` is always empty.

Callers load the facts: availability shared with the restaurant (Calendar read model), busy time (Calendar
`check-many` / occupancy), minutes already scheduled that week, blocks, history.
