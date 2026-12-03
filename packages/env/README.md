# @mesero/env

Validated configuration for every Mesero service. Variable names and defaults are specified in `docs/plan/env.md`.

## Usage

```ts
import { getEnv } from "@mesero/env";

const env = getEnv("payments");
env.PLATFORM_FEE_ENABLED; // boolean, default false
env.STRIPE_SECRET_KEY;    // string | undefined (secret)
```

`getEnv(service, source?)` returns a frozen object containing only the variables that service reads: the shared variables, its product switches, and its own variables. It validates everything in one pass and throws `EnvError` if anything is wrong.

```ts
import { EnvError, getEnv } from "@mesero/env";

try {
  getEnv("web");
} catch (err) {
  if (err instanceof EnvError) {
    err.missing; // names of unset required variables
    err.invalid; // names of variables that failed validation
  }
}
```

Error messages contain variable names and short reasons. They never contain values.

## Rules

- **Read configuration only through `getEnv`, never `process.env`.** This keeps validation, defaults and types in one place.
- `getEnv` caches its result per service when it reads `process.env`. Passing a custom `source` (as tests do) bypasses the cache.
- Empty strings count as unset.
- Booleans accept only `true`, `false`, `1` and `0` (case-insensitive).
- Secrets (keys, tokens, secrets, passwords) may be absent only when `NODE_ENV=test`. Outside tests, a required secret that is missing is reported as missing.
- `STRIPE_SECRET_KEY` values starting with `sk_live_` are refused unless `STRIPE_LIVE_MODE_ALLOWED=true`.
- `EVENT_BUS=qstash` requires the `QSTASH_*` variables. `SMS_PROVIDER=twilio` requires the `TWILIO_*` variables. `EMAIL_PROVIDER=resend` requires `EMAIL_API_KEY` and `EMAIL_FROM`.

## Scripts

```bash
pnpm --filter @mesero/env run lint
pnpm --filter @mesero/env run typecheck
pnpm --filter @mesero/env run test
```
