# @mesero/contracts

Single source of truth for cross-service shapes (Zod 3). If `docs/plan/api.md` disagrees, this package wins and the doc gets fixed.

- `enums` — every enum in `docs/plan/schemas.md` (a test enforces parity); `labels` — Spanish display labels.
- `municipios` — the 78 municipios as `{ code, name }`; `code` (e.g. `SAN_JUAN`) is the persisted `townCode`.
- `common` — ids, ISO timestamps, cents, `Problem` error body, `PageQuery`/`page()`.
- `api/*` — request bodies, queries and response DTOs per service.
- `events` — envelope, `EVENT_PAYLOADS` for every Appendix B event, `parseEvent()`.
- `parseOut(schema, value)` — validate a response before sending; strips unknown keys; errors carry paths only.

**Privacy rule (tested):** no response schema in `RESPONSE_SCHEMAS` may contain a key matching `/phone/i` unless it is a boolean flag (`phoneVerified`), except `ContactRevealDto`. Register every new response schema there. No response may contain `addressLine`.
