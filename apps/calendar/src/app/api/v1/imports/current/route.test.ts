// DELETE /api/v1/imports/current: removes the acting user's imported busy times on real Postgres.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../../generated/prisma/client';
import { createCalendarTestDb, CALENDAR_TEST_DB_URL, type CalendarTestDb } from '../../../../../test/calendar-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../../test/http-fixtures';
import { importIcs } from '../../../../../server/ics/import';
import { DELETE } from './route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../server/ics/deps', () => ({
  importDeps: () => ({
    prisma: state.prisma,
    now: () => new Date('2027-03-01T12:00:00Z'),
    cfg: { ICS_MAX_BYTES: 1_048_576, ICS_MAX_OCCURRENCES: 5000, ICS_WINDOW_PAST_DAYS: 7, ICS_WINDOW_FUTURE_DAYS: 90 },
  }),
}));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;
const U = '00000000-0000-4000-8000-0000000000e1';
const OTHER = '00000000-0000-4000-8000-0000000000e2';
const WRITE = ['imports:write'];
const fixture = () => new Uint8Array(readFileSync(fileURLToPath(new URL('../../../../../server/ics/fixtures/google.ics', import.meta.url))));

run('DELETE /api/v1/imports/current (real Postgres)', () => {
  let t: CalendarTestDb;
  let keys: TestKeys;
  const deps = () => ({
    prisma: state.prisma,
    now: () => new Date('2027-03-01T12:00:00Z'),
    cfg: { ICS_MAX_BYTES: 1_048_576, ICS_MAX_OCCURRENCES: 5000, ICS_WINDOW_PAST_DAYS: 7, ICS_WINDOW_FUTURE_DAYS: 90 },
  });

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createCalendarTestDb();
    state.prisma = t.prisma;
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.query('DELETE FROM occupancy_block; DELETE FROM imported_calendar');
  });

  it('204 and removes the acting user\'s blocks and import record; another user is untouched', async () => {
    await importIcs(deps(), U, fixture());
    await importIcs(deps(), OTHER, fixture());
    const res = await DELETE(apiRequest('DELETE', '/imports/current', { headers: await authFor(keys, U, WRITE) }), noParams());
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect((await t.query("SELECT user_id FROM occupancy_block WHERE kind = 'IMPORTED_BUSY'")).rows).toEqual(
      expect.arrayContaining([expect.objectContaining({ user_id: OTHER })]),
    );
    expect((await t.query('SELECT user_id FROM imported_calendar')).rows).toEqual([{ user_id: OTHER }]);
    expect((await t.query('SELECT user_id FROM occupancy_block')).rows.every((r) => (r as { user_id: string }).user_id === OTHER)).toBe(true);
  });

  it('204 when nothing was imported', async () => {
    const res = await DELETE(apiRequest('DELETE', '/imports/current', { headers: await authFor(keys, U, WRITE) }), noParams());
    expect(res.status).toBe(204);
  });

  it('401 without a token, 403 with the wrong scope', async () => {
    await expectProblem(await DELETE(apiRequest('DELETE', '/imports/current'), noParams()), 401, 'UNAUTHENTICATED');
    await expectProblem(
      await DELETE(apiRequest('DELETE', '/imports/current', { headers: await authFor(keys, U, ['availability:read']) }), noParams()),
      403,
      'FORBIDDEN',
    );
  });
});
