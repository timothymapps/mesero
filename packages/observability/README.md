# @mesero/observability

Shared logging and request-tracing helpers for Mesero services.

## Usage

```ts
import {
  createLogger,
  getRequestId,
  withRequestLogger,
  timeServiceCall,
  REQUEST_ID_HEADER,
} from "@mesero/observability";

const logger = createLogger({ service: "web", level: "info" });

// Per request: reuse a valid x-request-id or generate one.
const requestId = getRequestId(request.headers);
const log = withRequestLogger(logger, requestId);
response.setHeader(REQUEST_ID_HEADER, requestId);

// Time an outbound call. Logs one info/warn line; never logs args or results.
const customer = await timeServiceCall(log, { target: "stripe", op: "customers.retrieve" }, () =>
  stripe.customers.retrieve(id),
);
```

- `createLogger({ service, level?, destination? })`: pino logger with `service` in every line, ISO timestamps, and redaction.
- Redacted keys (at any depth up to 4 levels): `phone`, `phoneNumber`, `phoneE164`, `email`, `authorization`, `cookie`, `token`, `accessToken`, `refreshToken`, `secret`, `password`, `apiKey`, `stripeSecretKey`. Also `req.headers.authorization` and `req.headers.cookie`. Censor value: `"[Redacted]"`.
- `getRequestId(headers)`: accepts a `Headers` instance or a plain record. Keeps `x-request-id` if it matches `/^[A-Za-z0-9._-]{8,128}$/`; otherwise generates a UUID.

## Rules

- Never log request or response bodies. Log identifiers and outcomes only.
- Do not rely on redaction as a substitute for not logging sensitive values in the first place.
- Keep call arguments and results out of log fields; `timeServiceCall` only records `target`, `op`, `ms`, `ok` and, on failure, the error name.

## Scripts

- `pnpm --filter @mesero/observability run lint`
- `pnpm --filter @mesero/observability run typecheck`
- `pnpm --filter @mesero/observability run test`
