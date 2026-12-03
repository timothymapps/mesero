// T406 acceptance: E10 (cross-restaurant double booking), E11 (uploaded ICS blocks reservations) and
// gate M4 (committed shifts appear in the worker's feed). Through the HTTP route handlers on real Postgres.
import { randomUUID } from 'node:crypto';
import ICAL from 'ical.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { POST as reservePOST } from '../app/api/v1/occupancy/reserve/route';
import { POST as commitPOST } from '../app/api/v1/occupancy/[reservationId]/commit/route';
import { POST as importPOST } from '../app/api/v1/imports/route';
import { DELETE as importDELETE } from '../app/api/v1/imports/current/route';
import { POST as feedTokenPOST } from '../app/api/v1/feed-token/route';
import { GET as feedGET } from '../app/api/feed/[token]/route';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../test/calendar-test-db';
import { BASE, apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../test/http-fixtures';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
  now: new Date('2027-03-01T12:00:00.000Z'),
}));
vi.mock('../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys, CRON_SECRET: 'cron-test' }) }));
vi.mock('../server/occupancy/deps', () => ({
  occupancyDeps: () => ({ prisma: state.prisma, now: () => state.now, defaultTtlSeconds: 300 }),
}));
vi.mock('../server/ics/deps', () => ({
  importDeps: () => ({
    prisma: state.prisma,
    now: () => state.now,
    cfg: { ICS_MAX_BYTES: 1_048_576, ICS_MAX_OCCURRENCES: 5000, ICS_WINDOW_PAST_DAYS: 7, ICS_WINDOW_FUTURE_DAYS: 90 },
  }),
}));
vi.mock('../server/feed/deps', () => ({
  feedDeps: () => ({ prisma: state.prisma, now: () => state.now, pepper: 'test-pepper-0123456789abcdef', appUrl: 'https://calendar.example' }),
}));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;

const W = '00000000-0000-4000-8000-0000000000e1'; // the worker
const R_A = '00000000-0000-4000-8000-0000000000a1'; // restaurant A
const R_B = '00000000-0000-4000-8000-0000000000a2'; // restaurant B
const CALLER = '00000000-0000-4000-8000-0000000000d1'; // token subject for reserve/commit calls
const RESERVE = ['occupancy:reserve'];
const SLOT = { startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' };
const ADJACENT = { startAt: '2027-03-05T17:00:00.000Z', endAt: '2027-03-05T21:00:00.000Z' };
const LATER = { startAt: '2027-03-05T18:00:00.000Z', endAt: '2027-03-05T22:00:00.000Z' };
const PRIVATE_ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Acceptance//EN',
  'BEGIN:VEVENT',
  'UID:busy-1@example.test',
  'DTSTAMP:20270301T090000Z',
  'DTSTART:20270305T130000Z',
  'DTEND:20270305T170000Z',
  'SUMMARY:Privado',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const withRes = (reservationId: string) => ({ params: Promise.resolve({ reservationId }) });

run('T406 acceptance: Calendar (real Postgres)', () => {
  let t: CalendarTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { workforce: keys.pub, web: keys.pub };
    t = await createCalendarTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM occupancy_block; DELETE FROM outbox_event; DELETE FROM imported_calendar; DELETE FROM feed_token');
  });

  const reserveAs = async (tenant: string, restaurantId: string, slot = SLOT, key: string = randomUUID(), userId = W) =>
    reservePOST(
      apiRequest('POST', '/occupancy/reserve', {
        headers: { ...(await authFor(keys, CALLER, RESERVE, tenant)), 'idempotency-key': key },
        body: { userId, restaurantId, ...slot },
      }),
      noParams(),
    );

  const commitAs = async (tenant: string, reservationId: string, shiftId: string) =>
    commitPOST(
      apiRequest('POST', `/occupancy/${reservationId}/commit`, {
        headers: await authFor(keys, CALLER, RESERVE, tenant),
        body: { shiftId },
      }),
      withRes(reservationId),
    );

  const upload = (bytes: string) => {
    const form = new FormData();
    form.set('file', new File([bytes], 'calendar.ics', { type: 'text/calendar' }));
    return form;
  };

  describe('E10 two restaurants, one worker', () => {
    it('E10_two_restaurants_book_same_worker_one_succeeds_one_409_no_details', async () => {
      const [a, b] = await Promise.all([reserveAs(R_A, R_A), reserveAs(R_B, R_B)]);
      const statuses = [a.status, b.status].sort((x, y) => x - y);
      expect(statuses).toEqual([201, 409]);

      const winner = a.status === 201 ? a : b;
      const loser = a.status === 201 ? b : a;
      const winnerBody = (await winner.json()) as { reservationId: string };
      const loserBody = await expectProblem(loser, 409, 'OCCUPIED');

      expect(loserBody.detail).toBeUndefined();
      const serialized = JSON.stringify(loserBody);
      expect(serialized).not.toContain(R_A);
      expect(serialized).not.toContain(R_B);
      expect(serialized).not.toContain(winnerBody.reservationId);
      expect(serialized).not.toContain(SLOT.startAt);
      expect(serialized).not.toContain(SLOT.endAt);
      expect(serialized).not.toContain('2027-03-05');

      const rows = await t.query('SELECT id FROM occupancy_block');
      expect(rows.rowCount).toBe(1);
    });

    it('E10_after_commit_the_loser_stays_409_and_an_adjacent_slot_succeeds', async () => {
      const winner = await reserveAs(R_A, R_A);
      expect(winner.status).toBe(201);
      const { reservationId } = (await winner.json()) as { reservationId: string };
      const shiftId = randomUUID();
      expect((await commitAs(R_A, reservationId, shiftId)).status).toBe(204);

      await expectProblem(await reserveAs(R_B, R_B), 409, 'OCCUPIED');
      expect((await reserveAs(R_B, R_B, ADJACENT)).status).toBe(201);
    });
  });

  describe('E11 uploaded ICS blocks a restaurant reservation', () => {
    it('E11_uploaded_ics_blocks_reservation_409', async () => {
      const upload200 = await importPOST(
        new Request(`${BASE}/imports`, {
          method: 'POST',
          headers: await authFor(keys, W, ['imports:write']),
          body: upload(PRIVATE_ICS),
        }),
        noParams(),
      );
      expect(upload200.status).toBe(200);
      expect(await upload200.json()).toMatchObject({ blockCount: 1 });

      const blocked = await expectProblem(await reserveAs(R_A, R_A, SLOT), 409, 'OCCUPIED');
      expect(blocked.detail).toBeUndefined();
      expect(JSON.stringify(blocked)).not.toContain('Privado');

      expect((await reserveAs(R_A, R_A, LATER)).status).toBe(201);

      const cleared = await importDELETE(
        apiRequest('DELETE', '/imports/current', { headers: await authFor(keys, W, ['imports:write']) }),
        noParams(),
      );
      expect(cleared.status).toBe(204);
      expect((await reserveAs(R_A, R_A, SLOT)).status).toBe(201);
    });
  });

  describe('gate M4 feed', () => {
    it('GateM4_feed_lists_confirmed_shifts', async () => {
      const reserved = await reserveAs(R_A, R_A, SLOT);
      expect(reserved.status).toBe(201);
      const { reservationId } = (await reserved.json()) as { reservationId: string };
      expect((await commitAs(R_A, reservationId, randomUUID())).status).toBe(204);

      const issued = await feedTokenPOST(
        apiRequest('POST', '/feed-token', { headers: await authFor(keys, W, ['availability:write']) }),
        noParams(),
      );
      expect(issued.status).toBe(201);
      const { url } = (await issued.json()) as { url: string };
      const path = new URL(url).pathname;
      const token = path.slice(path.lastIndexOf('/') + 1);

      const feed = await feedGET(new Request(`https://calendar.example${path}`), { params: Promise.resolve({ token }) });
      expect(feed.status).toBe(200);
      const body = await feed.text();
      expect(body.match(/BEGIN:VEVENT/g)?.length).toBe(1);

      const root = new ICAL.Component(ICAL.parse(body));
      const events = root.getAllSubcomponents('vevent');
      expect(events).toHaveLength(1);
      const dtstart = events[0]!.getFirstPropertyValue('dtstart') as ICAL.Time;
      expect(dtstart.toJSDate().toISOString()).toBe(SLOT.startAt);
    });
  });
});
