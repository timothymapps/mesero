// T1822: the in-app notifications list. Own rows only (token subject, no tenant), one entry per event, newest first,
// keyset pagination, unread marking, reminders left out, and never a phone number.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams } from '../../../../../test/http-fixtures';
import {
  createNotificationsTestDb,
  NOTIFICATIONS_TEST_DB_URL,
  type NotificationsTestDb,
} from '../../../../../test/notifications-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/db')>()),
  db: () => state.prisma,
}));

const list = await import('./route');
const seen = await import('./seen/route');

const run = NOTIFICATIONS_TEST_DB_URL ? describe : describe.skip;
const W = '00000000-0000-4000-8000-0000000000f1';
const W2 = '00000000-0000-4000-8000-0000000000f2';
const R = '00000000-0000-4000-8000-0000000000aa';
const PHONE = '+17875550123';
const ev = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 12, min));

type Item = { id: string; eventId: string; title: string; body: string; url: string | null; createdAt: string; unread: boolean };
type Inbox = { items: Item[]; nextCursor: string | null; unreadCount: number };

run('GET /deliveries/me, POST /deliveries/me/seen (real Postgres)', () => {
  let t: NotificationsTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createNotificationsTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.prisma.delivery.deleteMany();
    await t.prisma.inboxSeen.deleteMany();
    await t.prisma.smsContact.deleteMany();
  });

  const row = (userId: string, n: number, min: number, extra: Record<string, unknown> = {}) => ({
    userId,
    eventId: ev(n),
    channel: 'PUSH' as const,
    template: 'shift.assigned',
    title: `Aviso ${n}`,
    body: `Cuerpo ${n}`,
    url: '/me/shifts',
    status: 'SENT' as const,
    createdAt: at(min),
    ...extra,
  });

  const get = async (userId: string, qs = '') => {
    const res = await list.GET(apiRequest('GET', `/deliveries/me${qs}`, { headers: await authFor(keys, userId, ['notify:send']) }), noParams());
    expect(res.status).toBe(200);
    const text = await res.text();
    return { text, body: JSON.parse(text) as Inbox };
  };
  const markSeen = async (userId: string, upTo: string) =>
    seen.POST(
      apiRequest('POST', '/deliveries/me/seen', { headers: await authFor(keys, userId, ['notify:send']), body: { upTo } }),
      noParams(),
    );

  it('no token → 401, wrong scope → 403, on both routes', async () => {
    expect((await list.GET(apiRequest('GET', '/deliveries/me'), noParams())).status).toBe(401);
    await expectProblem(
      await list.GET(apiRequest('GET', '/deliveries/me', { headers: await authFor(keys, W, ['profile:read']) }), noParams()),
      403,
      'FORBIDDEN',
    );
    expect((await seen.POST(apiRequest('POST', '/deliveries/me/seen', { body: { upTo: at(0).toISOString() } }), noParams())).status).toBe(401);
  });

  it('only the caller’s own rows, newest first, no tenant needed (a tenant on the token changes nothing)', async () => {
    await t.prisma.delivery.createMany({ data: [row(W, 1, 1), row(W, 2, 2), row(W2, 3, 3, { title: 'Ajeno' })] });
    const { body } = await get(W);
    expect(body.items.map((i) => i.eventId)).toEqual([ev(2), ev(1)]);
    expect(body.items[0]).toMatchObject({ title: 'Aviso 2', body: 'Cuerpo 2', url: '/me/shifts', createdAt: at(2).toISOString(), unread: true });
    expect(body.nextCursor).toBeNull();

    const withTenant = await list.GET(
      apiRequest('GET', '/deliveries/me', { headers: await authFor(keys, W, ['notify:send'], R) }),
      noParams(),
    );
    expect(((await withTenant.json()) as Inbox).items.map((i) => i.eventId)).toEqual([ev(2), ev(1)]);
    expect((await get(W2)).body.items.map((i) => i.title)).toEqual(['Ajeno']);
  });

  it('one entry per event: rows on several channels collapse; SKIPPED and FAILED rows are listed', async () => {
    await t.prisma.delivery.createMany({
      data: [
        row(W, 1, 1, { channel: 'PUSH', status: 'FAILED' }),
        row(W, 1, 1, { channel: 'SMS' }),
        row(W, 2, 2, { status: 'SKIPPED', error: 'NO_CHANNEL' }),
      ],
    });
    const { body } = await get(W);
    expect(body.items.map((i) => i.eventId)).toEqual([ev(2), ev(1)]);
    expect(body.unreadCount).toBe(2);
  });

  it('shift reminders are left out (the pending one is in the future)', async () => {
    await t.prisma.delivery.createMany({
      data: [row(W, 1, 1), { ...row(W, 9, 2), eventId: `reminder:${ev(9)}:2026-12-02T10:00:00.000Z`, status: 'PENDING' }],
    });
    const { body } = await get(W);
    expect(body.items.map((i) => i.eventId)).toEqual([ev(1)]);
    expect(body.unreadCount).toBe(1);
  });

  it('keyset pagination: pages do not overlap or skip, including entries created at the same instant', async () => {
    const data = [];
    for (let n = 1; n <= 7; n++) data.push(row(W, n, n <= 3 ? 5 : n)); // 1, 2, 3 and 5 share a timestamp
    data.push(row(W, 1, 5, { channel: 'SMS' })); // a second channel of event 1
    await t.prisma.delivery.createMany({ data });
    const seenIds: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const { body }: { body: Inbox } = await get(W, `?limit=3${cursor ? `&cursor=${cursor}` : ''}`);
      seenIds.push(...body.items.map((i) => i.eventId));
      cursor = body.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(seenIds).toHaveLength(7);
    expect(new Set(seenIds).size).toBe(7);
    expect(seenIds.slice(0, 2)).toEqual([ev(7), ev(6)]);
    expect(seenIds.slice(2, 6).sort()).toEqual([ev(1), ev(2), ev(3), ev(5)]);
    expect(seenIds[6]).toBe(ev(4));
  });

  it('a malformed cursor or limit is 400', async () => {
    const headers = await authFor(keys, W, ['notify:send']);
    await expectProblem(await list.GET(apiRequest('GET', '/deliveries/me?cursor=nope', { headers }), noParams()), 400, 'VALIDATION');
    await expectProblem(await list.GET(apiRequest('GET', '/deliveries/me?limit=500', { headers }), noParams()), 400, 'VALIDATION');
  });

  it('unread: everything is unread until marked; marking up to an entry reads it and the older ones, for the caller only', async () => {
    await t.prisma.delivery.createMany({ data: [row(W, 1, 1), row(W, 2, 2), row(W, 3, 3), row(W2, 4, 3)] });
    expect((await get(W)).body.unreadCount).toBe(3);

    expect((await markSeen(W, at(2).toISOString())).status).toBe(204);
    const { body } = await get(W);
    expect(body.items.map((i) => [i.eventId, i.unread])).toEqual([
      [ev(3), true],
      [ev(2), false],
      [ev(1), false],
    ]);
    expect(body.unreadCount).toBe(1);

    // Never backwards (another tab with an older list), never past now.
    expect((await markSeen(W, at(0).toISOString())).status).toBe(204);
    expect((await get(W)).body.unreadCount).toBe(1);
    expect((await markSeen(W, '2999-01-01T00:00:00.000Z')).status).toBe(204);
    const mark = await t.prisma.inboxSeen.findUniqueOrThrow({ where: { userId: W } });
    expect(mark.seenAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await get(W)).body.unreadCount).toBe(0);

    // The other user's mark is untouched.
    expect((await get(W2)).body.unreadCount).toBe(1);
  });

  it('seen: a malformed body is 400 and writes nothing', async () => {
    const headers = await authFor(keys, W, ['notify:send']);
    await expectProblem(await seen.POST(apiRequest('POST', '/deliveries/me/seen', { headers, body: { upTo: 'ayer' } }), noParams()), 400, 'VALIDATION');
    expect(await t.prisma.inboxSeen.count()).toBe(0);
  });

  it('never carries a phone number: the DTO has no phone, even with an SMS contact and an SMS delivery', async () => {
    await t.prisma.smsContact.create({ data: { userId: W, phoneE164: PHONE } });
    await t.prisma.delivery.createMany({ data: [row(W, 1, 1, { channel: 'SMS', body: 'Tienes un turno nuevo el lunes.' })] });
    const { text, body } = await get(W);
    expect(body.items).toHaveLength(1);
    expect(text).not.toContain(PHONE);
    expect(text).not.toContain('5550123');
    expect(text).not.toMatch(/\+1\d{10}|\b\d{3}[-. ]?\d{3}[-. ]?\d{4}\b/);
    expect(Object.keys(body.items[0]!).sort()).toEqual(['body', 'createdAt', 'eventId', 'id', 'template', 'title', 'unread', 'url']);
  });
});
