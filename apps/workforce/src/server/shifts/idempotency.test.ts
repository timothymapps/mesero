import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../test/workforce-test-db';
import { WorkforceError } from './errors';
import { abandon, claim, complete, requestHash, scopedKey, stableJson, STALE_MS } from './idempotency';

describe('idempotency hashing', () => {
  it('ignores key order and undefined fields; differs for different bodies', () => {
    expect(stableJson({ b: 1, a: { d: 2, c: undefined } })).toBe(stableJson({ a: { d: 2 }, b: 1 }));
    const k = randomUUID();
    expect(requestHash({ key: k, op: 'x', request: { a: 1 } })).not.toBe(requestHash({ key: k, op: 'x', request: { a: 2 } }));
  });
  it('scopes keys per user and operation', () => {
    const k = randomUUID();
    expect(scopedKey('u1', { key: k, op: 'a', request: {} })).not.toBe(scopedKey('u2', { key: k, op: 'a', request: {} }));
    expect(scopedKey('u1', { key: k, op: 'a', request: {} })).not.toBe(scopedKey('u1', { key: k, op: 'b', request: {} }));
  });
});

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

run('idempotency claims (real Postgres)', () => {
  let t: WorkforceTestDb;
  beforeAll(async () => {
    t = await createWorkforceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('claim → pending for others → complete → stored; other body → IDEMPOTENCY_CONFLICT', async () => {
    const key = randomUUID();
    const c = await claim(t.prisma, key, 'h1');
    expect(c.kind).toBe('claimed');
    expect((await claim(t.prisma, key, 'h1')).kind).toBe('pending');
    await t.prisma.$transaction((tx) => complete(tx, key, (c as { token: Date }).token, { status: 201, body: { ok: 1 } }));
    expect(await claim(t.prisma, key, 'h1')).toEqual({ kind: 'stored', res: { status: 201, body: { ok: 1 } } });
    await expect(claim(t.prisma, key, 'h2')).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('abandon frees the key for a retry', async () => {
    const key = randomUUID();
    const c = (await claim(t.prisma, key, 'h')) as { kind: 'claimed'; token: Date };
    await abandon(t.prisma, key, c.token);
    expect((await claim(t.prisma, key, 'h')).kind).toBe('claimed');
  });

  it('a stale pending claim is taken over, and the old owner can no longer complete it', async () => {
    const key = randomUUID();
    const old = (await claim(t.prisma, key, 'h', new Date(Date.now() - STALE_MS - 1000))) as { token: Date };
    const fresh = await claim(t.prisma, key, 'h');
    expect(fresh.kind).toBe('claimed');
    const err = await t.prisma
      .$transaction((tx) => complete(tx, key, old.token, { status: 200, body: {} }))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkforceError);
    expect((err as WorkforceError).code).toBe('CONFLICT');
  });
});
