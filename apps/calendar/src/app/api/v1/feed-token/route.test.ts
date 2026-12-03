// T404: feed-token issue/revoke on real Postgres. Only the HMAC of the token may reach the database.
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client';
import { createCalendarTestDb, CALENDAR_TEST_DB_URL, type CalendarTestDb } from '../../../../test/calendar-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import { DELETE, POST } from './route';

const PEPPER = 'test-pepper-0123456789abcdef';
const APP_URL = 'https://calendar.example/';
const NOW = new Date('2027-03-01T12:00:00Z');

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
  pepper: undefined as string | undefined,
}));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../server/feed/deps', () => ({
  feedDeps: () => ({ prisma: state.prisma, now: () => NOW, pepper: state.pepper, appUrl: APP_URL }),
}));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;
const U = '00000000-0000-4000-8000-0000000000e1';
const SCOPE = ['availability:write'];

run('feed-token routes (real Postgres)', () => {
  let t: CalendarTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    state.pepper = PEPPER;
    t = await createCalendarTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    state.pepper = PEPPER;
    await t.query('DELETE FROM feed_token');
  });

  const issue = async (userId = U) => POST(apiRequest('POST', '/feed-token', { headers: await authFor(keys, userId, SCOPE) }), noParams());
  const tokenOf = (url: string) => url.slice(url.indexOf('/api/feed/') + '/api/feed/'.length);

  it('POST returns 201 with a feed URL whose token is 43 base64url characters', async () => {
    const res = await issue();
    expect(res.status).toBe(201);
    const { url } = (await res.json()) as { url: string };
    expect(url).toMatch(/^https:\/\/calendar\.example\/api\/feed\/[A-Za-z0-9_-]{43}$/);
  });

  it('stores only the HMAC of the token; the raw token appears in no column', async () => {
    const { url } = (await (await issue()).json()) as { url: string };
    const token = tokenOf(url);
    const rows = (await t.query('SELECT user_id, token_hash, created_at FROM feed_token')).rows as {
      user_id: string;
      token_hash: string;
    }[];
    expect(rows).toHaveLength(1);
    const row = rows[0] as { user_id: string; token_hash: string };
    expect(row.user_id).toBe(U);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.token_hash).toBe(createHmac('sha256', PEPPER).update(token).digest('hex'));
    expect(row.token_hash).not.toBe(token);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('regenerating replaces the stored hash (one row per user)', async () => {
    const first = tokenOf(((await (await issue()).json()) as { url: string }).url);
    const second = tokenOf(((await (await issue()).json()) as { url: string }).url);
    expect(second).not.toBe(first);
    const rows = (await t.query('SELECT token_hash FROM feed_token')).rows as { token_hash: string }[];
    expect(rows).toHaveLength(1);
    const row = rows[0] as { token_hash: string };
    expect(row.token_hash).toBe(createHmac('sha256', PEPPER).update(second).digest('hex'));
  });

  it('DELETE revokes the user token (204) and is idempotent', async () => {
    await issue();
    const headers = await authFor(keys, U, SCOPE);
    const first = await DELETE(apiRequest('DELETE', '/feed-token', { headers }), noParams());
    expect(first.status).toBe(204);
    expect(await t.query('SELECT 1 FROM feed_token')).toMatchObject({ rowCount: 0 });
    expect((await DELETE(apiRequest('DELETE', '/feed-token', { headers }), noParams())).status).toBe(204);
  });

  it('refuses a missing pepper with 500 and stores nothing', async () => {
    state.pepper = undefined;
    const res = await issue();
    await expectProblem(res, 500, 'INTERNAL');
    expect(await t.query('SELECT 1 FROM feed_token')).toMatchObject({ rowCount: 0 });
  });

  it('401 without a token and 403 with the wrong scope', async () => {
    expect((await POST(apiRequest('POST', '/feed-token'), noParams())).status).toBe(401);
    expect((await DELETE(apiRequest('DELETE', '/feed-token'), noParams())).status).toBe(401);
    await expectProblem(
      await POST(apiRequest('POST', '/feed-token', { headers: await authFor(keys, U, ['availability:read']) }), noParams()),
      403,
      'FORBIDDEN',
    );
  });
});
