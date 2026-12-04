# Marketplace matching (T609)

How an offer or application becomes a booked shift, and what each failure and cancellation means. Code:
`apps/marketplace/src/domain/offers/offers.ts`, Workforce `bookGigShift`, Core `server/events/consumer.ts`.

## The two yeses

| Kind | First yes (creates the offer) | Second yes (`POST /offers/{id}/respond` ACCEPT) |
|---|---|---|
| `OFFER` | Owner/manager of the posting's restaurant (`postings:write` + tenant) → status `OFFERED` | The worker → `ACCEPTED_BY_WORKER` |
| `APPLICATION` | The worker, on a public posting → status `APPLIED` | Owner/manager → `ACCEPTED_BY_RESTAURANT` |

- One offer per (posting, worker). Rate (`hourlyRateCents`) and `tipPolicy` are **frozen on the offer** at creation;
  later posting edits do not change it.
- An offer expires at `min(created + OFFER_TTL_HOURS, posting start)`. Expired offers cannot be accepted
  (respond answers 409 and marks it `EXPIRED`); the `/api/internal/offers/expire` cron sweeps the rest.
- Either side may DECLINE only when it is their move (the answering side). There is no withdraw yet.
- Blocked pairs, hidden profiles and unlisted restaurants all answer 404 (nothing is revealed).
- Payouts: applying, and a worker accepting an offer, need Payments to report payouts enabled
  (`422 PAYOUTS_NOT_ENABLED`). Stubbed to "enabled" until T802.
- **One side only (E15):** nothing is reserved, assigned, granted or charged.

## After both yeses

1. In one transaction (the posting row is locked, so accepts on one posting run one at a time):
   the offer becomes `ACCEPTED_*`, and a `Match` is created in `RESERVING`. If the shift already has a live match,
   the new match is created directly as `FAILED` (`SHIFT_TAKEN`). If the posting is no longer open, the accept
   is refused with 409 and nothing changes. The partial unique index `match_one_confirmed_per_shift` is the last guard.
2. Marketplace calls Workforce `POST /shifts/{shiftId}/book` (issuer `marketplace`, scope `shifts:book`,
   Idempotency-Key = match id, token `sub` = the worker so every retry has the same idempotency scope).
   Workforce reserves the worker's time in Calendar, assigns them through a `BOOKING` staff ref (never ACTIVE, so
   never listed as staff or schedulable elsewhere), and commits the reservation.
3. Outcome:
   - **Booked** → match `CONFIRMED`, posting `FILLED`, every other pending offer on the posting `EXPIRED`;
     events `marketplace.match.confirmed` and `marketplace.posting.filled`. **Exactly one** `match.confirmed` (E16).
   - **Worker busy** (Calendar: occupied) → match `FAILED` (`WORKER_BUSY`), `marketplace.match.failed` (notify
     both). The posting stays `OPEN` for someone else.
   - **Shift taken / cancelled / gone** → match `FAILED` (`SHIFT_UNAVAILABLE`).
   - **Workforce unreachable or unclear** → match stays `RESERVING`. The `/api/internal/matches/retry` cron calls
     book again with the same key; a booking that did happen is replayed as success.
4. **Contact grant:** Core consumes `marketplace.match.confirmed` and creates one `ContactGrant(BOOKING)` for the
   restaurant and the worker, expiring `CONTACT_GRANT_AFTER_SHIFT_DAYS` after the shift ends. No other event creates
   a grant. Only the restaurant OWNER can reveal the phone, and every reveal is logged.

Two workers accepted at the same moment (E17): exactly one `CONFIRMED`; the other gets a `FAILED` match or a 409.

## Cancelling a confirmed match (consequences; the endpoint is not built yet)

Appendix D allows `CONFIRMED → CANCELLED` by either side **before the shift starts**. When it is built:

- Workforce: the GIG shift is unassigned (Calendar occupancy released) and goes back to open; the posting returns
  to `OPEN` if the start is still ahead, otherwise `EXPIRED`.
- Core: the `BOOKING` grant is revoked (`revokedAt`) by a `marketplace.match.cancelled` event (to add to the
  catalog), so the phone cannot be revealed after cancellation.
- Payments: nothing has been charged before `COMPLETED`, so there is nothing to refund. A late-cancellation fee is
  **not** charged (platform fee is off; G5 decides any policy before real users).
- Reputation: a cancellation is recorded on the match for both sides; it does not change ratings. Repeated late
  cancellations are a moderation signal (reports, T611), not an automatic penalty.
- Both sides are notified.

## Not yet

- Withdrawing your own offer/application; cancelling a confirmed match (above).
- `COMPLETED` / `PAID` (T802 and Payments).
- The schedule UI shows a booked gig worker's shift through `staffName`; their BOOKING ref is not a staff row.
