# @mesero/events

Transactional outbox, event bus and idempotent consumer, shared by every service. Talks SQL through a small adapter (`prismaDb(client)` / `prismaTx(tx)`), so it works with each service's own Prisma client. Tables (`outbox_event`, `processed_event`) are unqualified and resolve through the service role's `search_path`; reference DDL in `sql/shared_tables.sql`, Prisma models in `docs/plan/schemas.md`.

```ts
// producer, inside the business transaction
await prisma.$transaction(async (tx) => {
  await tx.shift.update(...);
  await enqueue(prismaTx(tx), { type: 'workforce.shift.assigned', aggregateId: shift.id, aggregateVersion: shift.version, tenantId, data });
});

// app/api/internal/outbox/drain/route.ts  (Vercel Schedule)
const handler = outboxDrainRoute({ cronSecret: () => env.CRON_SECRET, drain: () => drainOutbox({ db: prismaDb(prisma), bus }) });
export { handler as GET, handler as POST };

// app/api/internal/events/route.ts  (consumer)
export const POST = eventsIngestRoute({
  verify: (req, body) => verifyQStashSignature({ signature: req.headers.get('upstash-signature'), body, currentSigningKey, nextSigningKey, url }),
  handle: (event) => consumeOnce(prismaDb(prisma), event, (tx, e) => handlers[e.type]?.(tx, e) ?? Promise.resolve()),
});
```

Guarantees: at-least-once delivery; publish order = insertion order (`seq`); a failed publish defers later events of the same aggregate; one drain per schema at a time (advisory lock); consumers skip duplicate ids and non-newer `aggregateVersion`s, and handler writes commit atomically with the processed marker. `EVENT_BUS=memory` → `InMemoryBus`.

Tests: DB tests need `EVENTS_TEST_DATABASE_URL` (a scratch database; each run uses its own schema). They are skipped locally without it and **fail** under `CI` without it.
