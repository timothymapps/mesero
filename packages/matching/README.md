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

## Staff suggestions (T1601)

`rankStaff(slot, candidates)` ranks a restaurant's own active staff for one shift on its board ("Sugeridos" in the
shift editor). Inputs are only what that restaurant may see: its own shifts, availability shared with it, anonymous
busy time elsewhere and approved days off, plus the person's worker-profile preferences when they have one.

- Hard (`staffHardCheck`, first failure wins): `position` (one of their board position ids or profile codes; nobody
  known yet passes) → `time_off` → `busy` (another shift here or busy time elsewhere overlaps). Failures go to `excluded`.
- Soft, `STAFF_WEIGHTS`: availability 0.4 (covers 1, never shared 0.5, outside 0), hours 0.25 (1 − week minutes / 40 h;
  0 over their weekly max), preference 0.2 (share of the day/band/length preferences they set that the slot meets; none
  set 0.5), rest 0.15 (8 h or more 1, linear below). Order: score desc, ties in input order.
- `reasons` are typed (`available`, `not_shared`, `outside_availability`, `hours_this_week`, `over_weekly_max`,
  `preferred_schedule`, `outside_preferred_schedule`, `short_rest`); the web app writes them in es-PR.
