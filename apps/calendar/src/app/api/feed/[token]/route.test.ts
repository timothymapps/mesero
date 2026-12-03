// T404: the public ICS feed on real Postgres: window, kinds, owner isolation, the 404 contract, token lifecycle.
import ICAL from 'ical.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client';
import { createCalendarTestDb, CALENDAR_TEST_DB_URL, type CalendarTestDb } from '../../../../test/calendar-test-db';
import { apiRequest, authFor, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import { DELETE, POST } from '../../v1/feed-token/route';
import { GET } from './route';

const PEPPER = 'test-pepper-0123456789abcdef';
const APP_URL = 'https://calendar.example';
const NOW = new Date('2027-03-01T12:00:00Z');

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../server/feed/deps', () => ({
  feedDeps: () => ({ prisma: state.prisma, now: () => NOW, pepper: PEPPER, appUrl: APP_URL }),
}));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;
const U1 = '00000000-0000-4000-8000-0000000000e1';
const U2 = '00000000-0000-4000-8000-0000000000e2';
const R1 = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const R_MISSING = '00000000-0000-4000-8000-0000000000a3';
const SCOPE = ['availability:write'];
const RESTAURANT_1 = 'Café, Bar; y "Más"';
const RESTAURANT_2 = 'Cafe\\Bar';

const feedGet = (token: string) =>
  GET(new Request(`${APP_URL}/api/feed/${token}`), { params: Promise.resolve({ token }) });

run('public ICS feed (real Postgres)', () => {
  let t: CalendarTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createCalendarTestDb();
    state.prisma = t.prisma;
    await t.query(
      `INSERT INTO restaurant_ref (restaurant_id, name, version, updated_at) VALUES ($1, $2, 1, now()), ($3, $4, 1, now())`,
      [R1, RESTAURANT_1, R2, RESTAURANT_2],
    );
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM occupancy_block; DELETE FROM feed_token');
  });

  type Kind = 'SHIFT' | 'RESERVED' | 'IMPORTED_BUSY';
  const block = (o: { user: string; start: string; end: string; kind: Kind; source?: string | null; restaurant?: string | null }) => {
    const restaurant = o.restaurant !== undefined ? o.restaurant : o.kind === 'IMPORTED_BUSY' ? null : R1;
    const source = o.source !== undefined ? o.source : o.kind === 'SHIFT' ? `shift-${o.start}-${o.user}` : null;
    const expires = o.kind === 'RESERVED' ? '2099-01-01T00:00Z' : null;
    return t.query(
      `INSERT INTO occupancy_block (id, user_id, start_at, end_at, kind, source_id, restaurant_id, reservation_expires_at)
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4::"OccupancyKind", $5, $6, $7)`,
      [o.user, o.start, o.end, o.kind, source, restaurant, expires],
    );
  };

  /** Issues a feed for `userId` through the real POST route and returns the raw token. */
  const issue = async (userId = U1): Promise<string> => {
    const res = await POST(apiRequest('POST', '/feed-token', { headers: await authFor(keys, userId, SCOPE) }), noParams());
    expect(res.status).toBe(201);
    const { url } = (await res.json()) as { url: string };
    return url.slice(url.lastIndexOf('/') + 1);
  };

  const expectNotFound = async (res: Response) => {
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await res.text()).toBe('Not found');
  };

  it('serves the owner shifts in the window as a VCALENDAR with only the allowed properties', async () => {
    await block({ user: U1, start: '2027-01-29T20:00:00Z', end: '2027-01-30T18:00:00Z', kind: 'SHIFT', restaurant: R1 }); // ends inside the window
    await block({ user: U1, start: '2027-03-02T14:00:00Z', end: '2027-03-02T22:00:00Z', kind: 'SHIFT', restaurant: R1 });
    await block({ user: U1, start: '2027-03-03T14:00:00Z', end: '2027-03-03T22:00:00Z', kind: 'SHIFT', restaurant: R2 });
    await block({ user: U1, start: '2027-03-04T14:00:00Z', end: '2027-03-04T22:00:00Z', kind: 'SHIFT', restaurant: R_MISSING });
    await block({ user: U1, start: '2026-06-01T14:00:00Z', end: '2026-06-01T22:00:00Z', kind: 'SHIFT', restaurant: R1 }); // before window
    await block({ user: U1, start: '2028-01-10T14:00:00Z', end: '2028-01-10T22:00:00Z', kind: 'SHIFT', restaurant: R1 }); // after window
    await block({ user: U1, start: '2027-03-06T14:00:00Z', end: '2027-03-06T22:00:00Z', kind: 'RESERVED', restaurant: R1 });
    await block({ user: U1, start: '2027-03-07T10:00:00Z', end: '2027-03-07T12:00:00Z', kind: 'IMPORTED_BUSY', restaurant: null });
    await block({ user: U2, start: '2027-03-08T14:00:00Z', end: '2027-03-08T22:00:00Z', kind: 'SHIFT', restaurant: R1 });

    const token = await issue(U1);
    const res = await feedGet(token);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('content-disposition')).toBe('inline; filename="turnos.ics"');

    const body = await res.text();
    expect(body).toContain('DTSTART:20270302T140000Z');
    expect(body).not.toMatch(/DESCRIPTION|LOCATION|ATTENDEE/);

    const events = new ICAL.Component(ICAL.parse(body)).getAllSubcomponents('vevent');
    const byUid = new Map(events.map((e) => [e.getFirstPropertyValue('uid') as string, e]));
    expect([...byUid.keys()].sort()).toEqual(
      [
        'shift-2027-01-29T20:00:00Z-' + U1 + '@mesero',
        'shift-2027-03-02T14:00:00Z-' + U1 + '@mesero',
        'shift-2027-03-03T14:00:00Z-' + U1 + '@mesero',
        'shift-2027-03-04T14:00:00Z-' + U1 + '@mesero',
      ].sort(),
    );
    expect(byUid.get(`shift-2027-03-02T14:00:00Z-${U1}@mesero`)?.getFirstPropertyValue('summary')).toBe(`Turno — ${RESTAURANT_1}`);
    expect(byUid.get(`shift-2027-03-03T14:00:00Z-${U1}@mesero`)?.getFirstPropertyValue('summary')).toBe(`Turno — ${RESTAURANT_2}`);
    expect(byUid.get(`shift-2027-03-04T14:00:00Z-${U1}@mesero`)?.getFirstPropertyValue('summary')).toBe('Turno');
    for (const e of events) {
      expect(e.getAllProperties().map((p) => p.name).sort()).toEqual(['dtend', 'dtstamp', 'dtstart', 'summary', 'uid']);
    }
  });

  it('returns the same 404 for a malformed token and for an unknown well-formed token', async () => {
    const reference = await GET(new Request(`${APP_URL}/api/feed/x`), { params: Promise.resolve({ token: 'x' }) });
    await expectNotFound(reference);
    await expectNotFound(await feedGet('a'.repeat(42)));
    await expectNotFound(await feedGet(`${'a'.repeat(42)}+`));
    await expectNotFound(await feedGet('b'.repeat(43)));
  });

  it('a regenerated token stops working and the new one works', async () => {
    const old = await issue(U1);
    expect((await feedGet(old)).status).toBe(200);
    const fresh = await issue(U1);
    expect(fresh).not.toBe(old);
    await expectNotFound(await feedGet(old));
    expect((await feedGet(fresh)).status).toBe(200);
  });

  it('DELETE revokes the feed: 204, then the URL is 404', async () => {
    const token = await issue(U1);
    const res = await DELETE(apiRequest('DELETE', '/feed-token', { headers: await authFor(keys, U1, SCOPE) }), noParams());
    expect(res.status).toBe(204);
    await expectNotFound(await feedGet(token));
  });
});
