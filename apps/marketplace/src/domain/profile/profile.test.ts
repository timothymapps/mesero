// Worker profile domain (T602). E6 is pure and always runs; the storage tests run on real Postgres when
// MARKETPLACE_TEST_DATABASE_URL is set.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PutProfileBody, WorkerCardDto, WorkerProfileDto } from '@mesero/contracts';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError } from '../../server/errors';
import { getMyProfile, putMyProfile, toProfileDto, toWorkerCard, type WorkerProfileRow } from './profile';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const U1 = '00000000-0000-4000-8000-0000000000e1';
const U2 = '00000000-0000-4000-8000-0000000000e2';

function rowFixture(over: Partial<WorkerProfileRow> = {}): WorkerProfileRow {
  return {
    userId: U1,
    firstName: 'Ana',
    lastInitial: 'R',
    bio: null,
    photoUrl: null,
    positions: ['SERVER'],
    townCodes: ['SAN_JUAN'],
    preferredDays: [1, 3],
    preferredBands: ['DINNER'],
    maxHoursPerWeek: 30,
    minHourlyCents: 1250,
    minShiftMinutes: 240,
    maxShiftMinutes: 480,
    discoverable: true,
    phoneVerified: true,
    ratingAvg: 4.5,
    ratingCount: 2,
    updatedAt: new Date('2027-01-01T00:00:00.000Z'),
    ...over,
  };
}

function body(over: Partial<PutProfileBody> = {}): PutProfileBody {
  return {
    firstName: 'Ana',
    lastInitial: 'R',
    bio: null,
    positions: ['SERVER'],
    townCodes: ['SAN_JUAN'],
    preferredDays: [1],
    preferredBands: ['DINNER'],
    maxHoursPerWeek: null,
    minHourlyCents: null,
    minShiftMinutes: null,
    maxShiftMinutes: null,
    discoverable: false,
    ...over,
  };
}

describe('E6_worker_card_has_no_phone_email_or_surname', () => {
  const leaky = {
    ...rowFixture(),
    phone: '+17875550101',
    email: 'ana@example.com',
    lastName: 'Rivera',
    surname: 'Rivera',
  } as WorkerProfileRow;

  it('toWorkerCard output and its JSON carry no phone digits, no @ and no surname', () => {
    const card = toWorkerCard(leaky);
    const json = JSON.stringify(card);
    expect(json).not.toContain('7875550101');
    expect(json).not.toContain('@');
    expect(json).not.toContain('Rivera');
    expect(Object.keys(card).filter((k) => /phone(?!Verified)|email|surname|lastName/i.test(k))).toEqual([]);
    expect(WorkerCardDto.parse(card)).toEqual(card);
  });

  it('toProfileDto output and its JSON carry no phone digits, no @ and no surname', () => {
    const dto = toProfileDto(leaky);
    const json = JSON.stringify(dto);
    expect(json).not.toContain('7875550101');
    expect(json).not.toContain('@');
    expect(json).not.toContain('Rivera');
    expect(Object.keys(dto).filter((k) => /phone(?!Verified)|email|surname|lastName/i.test(k))).toEqual([]);
    expect(WorkerProfileDto.parse(dto)).toEqual(dto);
  });

  it('adds availability only when windows are passed', () => {
    expect('availability' in toWorkerCard(leaky)).toBe(false);
    const windows = [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }];
    expect(toWorkerCard(leaky, windows).availability).toEqual({ windows });
  });
});

run('worker profile storage (Postgres)', () => {
  let t: MarketplaceTestDb;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('NOT_FOUND before the first PUT', async () => {
    await expect(getMyProfile(t.prisma, U1)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('creates, reads back, and keeps phoneVerified and rating untouched on update', async () => {
    const created = await putMyProfile(t.prisma, U1, body({ bio: '  Mesera con experiencia  ', photoUrl: 'https://example.com/a.jpg' }));
    expect(created).toMatchObject({ userId: U1, firstName: 'Ana', bio: 'Mesera con experiencia', photoUrl: 'https://example.com/a.jpg', discoverable: false });
    expect(created.phoneVerified).toBe(false);
    expect(created.ratingAvg).toBeNull();
    expect(created.ratingCount).toBe(0);

    await t.query(`UPDATE worker_profile SET phone_verified = true, rating_avg = 4.8, rating_count = 5 WHERE user_id = $1`, [U1]);
    const updated = await putMyProfile(t.prisma, U1, body({ firstName: 'Ana M', discoverable: true }));
    expect(updated).toMatchObject({ firstName: 'Ana M', discoverable: true, phoneVerified: true, ratingAvg: 4.8, ratingCount: 5 });
    expect(updated.photoUrl).toBe('https://example.com/a.jpg');

    const read = await getMyProfile(t.prisma, U1);
    expect(read).toEqual(updated);
  });

  it('normalises lists, trims bio, maps empty bio to null, and stores the body values', async () => {
    const saved = await putMyProfile(
      t.prisma,
      U2,
      body({
        positions: ['SERVER', 'BUSSER', 'SERVER'],
        townCodes: ['SAN_JUAN', 'CAROLINA', 'SAN_JUAN'],
        preferredDays: [5, 1, 5, 0],
        preferredBands: ['DINNER', 'LUNCH', 'DINNER'],
        bio: '   ',
        maxHoursPerWeek: 40,
        minHourlyCents: 1250,
        minShiftMinutes: 240,
        maxShiftMinutes: 480,
        discoverable: true,
      }),
    );
    expect(saved.positions).toEqual(['BUSSER', 'SERVER']);
    expect(saved.townCodes).toEqual(['CAROLINA', 'SAN_JUAN']);
    expect(saved.preferredDays).toEqual([0, 1, 5]);
    expect(saved.preferredBands).toEqual(['DINNER', 'LUNCH']);
    expect(saved.bio).toBeNull();
    expect(saved).toMatchObject({ maxHoursPerWeek: 40, minHourlyCents: 1250, minShiftMinutes: 240, maxShiftMinutes: 480, discoverable: true });
  });

  it('rejects minShiftMinutes greater than maxShiftMinutes with VALIDATION', async () => {
    const err = await putMyProfile(t.prisma, U2, body({ minShiftMinutes: 600, maxShiftMinutes: 300 })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MarketplaceError);
    expect(err).toMatchObject({ code: 'VALIDATION', message: 'minShiftMinutes must be <= maxShiftMinutes' });
  });
});
