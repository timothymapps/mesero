// POST /api/v1/imports: multipart upload, size limits, problem responses, no network, real Postgres.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client';
import { createCalendarTestDb, CALENDAR_TEST_DB_URL, type CalendarTestDb } from '../../../../test/calendar-test-db';
import { BASE, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import { POST } from './route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../server/ics/deps', () => ({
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
const LIMIT = 1_048_576;
const ENVELOPE = 16 * 1024;

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../../../../server/ics/fixtures/${name}`, import.meta.url)));

function upload(headers: Record<string, string>, bytes: Uint8Array | Buffer | string, name = 'calendar.ics') {
  const form = new FormData();
  form.set('file', new File([bytes], name, { type: 'text/calendar' }));
  return new Request(`${BASE}/imports`, { method: 'POST', headers, body: form });
}

run('POST /api/v1/imports (real Postgres)', () => {
  let t: CalendarTestDb;
  let keys: TestKeys;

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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('200 with the summary; blocks stored for the acting user only', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await POST(upload(await authFor(keys, U, WRITE), fixture('google.ics')), noParams());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      blockCount: 3,
      rangeStart: '2027-03-02T15:00:00.000Z',
      rangeEnd: '2027-03-16T18:45:00.000Z',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    const rows = await t.query('SELECT user_id FROM occupancy_block');
    expect(rows.rows.every((r) => (r as { user_id: string }).user_id === U)).toBe(true);
  });

  it('private text never reaches the stored rows (SUMMARY, URL, ATTACH) and no URL is fetched', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await POST(upload(await authFor(keys, U, WRITE), fixture('secret.ics')), noParams());
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).not.toContain('Cita');
    expect(fetchSpy).not.toHaveBeenCalled();
    const stored = JSON.stringify(
      (await t.query('SELECT * FROM occupancy_block')).rows.concat((await t.query('SELECT * FROM imported_calendar')).rows),
    );
    expect(stored).not.toContain('Cita');
    expect(stored).not.toContain('example.test');
  });

  it('413 when the declared content-length exceeds the file limit plus the multipart allowance', async () => {
    const headers = { ...(await authFor(keys, U, WRITE)), 'content-length': String(LIMIT + ENVELOPE + 1) };
    const req = new Request(`${BASE}/imports`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'multipart/form-data; boundary=x' },
      body: 'x',
    });
    await expectProblem(await POST(req, noParams()), 413, 'VALIDATION');
  });

  it('413 for a streamed body without content-length that exceeds the cap (stops reading early)', async () => {
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024).fill(0x20);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += chunk.byteLength;
        if (pulled > (LIMIT + ENVELOPE) * 4) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const req = new Request(`${BASE}/imports`, {
      method: 'POST',
      headers: { ...(await authFor(keys, U, WRITE)), 'content-type': 'multipart/form-data; boundary=x' },
      body: stream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    expect(req.headers.get('content-length')).toBeNull();
    await expectProblem(await POST(req, noParams()), 413, 'VALIDATION');
    expect(pulled).toBeLessThan((LIMIT + ENVELOPE) * 2);
  });

  it('413 when the file itself is larger than the limit', async () => {
    const big = `BEGIN:VCALENDAR\n${' '.repeat(LIMIT + 1)}`;
    await expectProblem(await POST(upload(await authFor(keys, U, WRITE), big), noParams()), 413, 'VALIDATION');
  });

  it('400 when the file field is missing or the body is not multipart', async () => {
    const form = new FormData();
    form.set('other', 'x');
    const missing = new Request(`${BASE}/imports`, { method: 'POST', headers: await authFor(keys, U, WRITE), body: form });
    await expectProblem(await POST(missing, noParams()), 400, 'VALIDATION');

    const json = new Request(`${BASE}/imports`, {
      method: 'POST',
      headers: { ...(await authFor(keys, U, WRITE)), 'content-type': 'application/json' },
      body: '{"file":1}',
    });
    await expectProblem(await POST(json, noParams()), 400, 'VALIDATION');
  });

  it('422 for garbage, bomb and step-cap files; the previous import is kept', async () => {
    await POST(upload(await authFor(keys, U, WRITE), fixture('google.ics')), noParams());
    for (const name of ['garbage.ics', 'bomb.ics', 'secondly.ics']) {
      const bytes = name === 'garbage.ics' ? 'not a calendar' : fixture(name);
      const res = await POST(upload(await authFor(keys, U, WRITE), bytes), noParams());
      await expectProblem(res, 422, 'UNPROCESSABLE');
    }
    expect((await t.query('SELECT block_count FROM imported_calendar')).rows).toEqual([{ block_count: 3 }]);
  }, 20_000);

  it('401 without a token and 403 with a token lacking imports:write', async () => {
    await expectProblem(await POST(upload({}, fixture('google.ics')), noParams()), 401, 'UNAUTHENTICATED');
    const wrong = upload(await authFor(keys, U, ['availability:read']), fixture('google.ics'));
    await expectProblem(await POST(wrong, noParams()), 403, 'FORBIDDEN');
  });

  it("another user's import is not replaced", async () => {
    await POST(upload(await authFor(keys, OTHER, WRITE), fixture('apple.ics')), noParams());
    await POST(upload(await authFor(keys, U, WRITE), fixture('google.ics')), noParams());
    const rows = (await t.query("SELECT user_id, block_count FROM imported_calendar ORDER BY user_id")).rows;
    expect(rows).toEqual([
      { user_id: U, block_count: 3 },
      { user_id: OTHER, block_count: 2 },
    ]);
  });
});

