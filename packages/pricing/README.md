# @mesero/pricing

Pay and platform-fee quotes for shifts. All money is integer cents; hourly rates are integer cents per hour. Pure TypeScript with no runtime dependencies. The package does not read environment variables; callers pass the fee configuration.

## Formula

- `payCents = round_half_up(hourlyRateCents × minutes / 60)`
- If the fee is enabled: `feeCents = clamp(round_half_up(payCents × bps / 10000), minCents, maxCents)`, where `maxCents = 0` means no cap. If the fee is disabled or `payCents = 0`, `feeCents = 0`.
- `totalChargeCents = payCents + feeCents`

The worker always receives exactly `payCents`. Stripe processing fees are not part of this calculation.

## API

- `payForMinutes(hourlyRateCents, minutes)`
- `quote({ hourlyRateCents, minutes, fee })` returns `{ payCents, feeCents, totalChargeCents, feeEnabled }`
- `estimatePay(hourlyRateCents, startAt, endAt)` floors the elapsed time to whole minutes
- `PricingError` is thrown for invalid input
