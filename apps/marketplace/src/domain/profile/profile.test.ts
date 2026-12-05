// Worker profile domain (T602). E6 is pure and always runs; the storage tests run on real Postgres when
// MARKETPLACE_TEST_DATABASE_URL is set.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_IMAGE_URL_HOSTS, imageUrlPolicy, PutProfileBody, TeamWorkerSummaryDto, WorkerCardDto, WorkerProfileDto, WorkerSummaryDto } from '@mesero/contracts';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError } from '../../server/errors';
import { GOOGLE_PHOTO, TEST_IMAGES } from '../../test/images';
import { getMyProfile, profileVersion, putMyProfile, toProfileDto, toTeamWorkerSummary, toWorkerCard, toWorkerSummary, type WorkerProfileRow } from './profile';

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
    galleryUrls: [],
    positions: ['SERVER'],
    cuisineTypes: [],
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

describe('photos follow the image URL rule (T1100)', () => {
  it.each([
    ['unknown host', 'https://tracker.example.com/pixel.gif'],
    ['http', 'http://lh3.googleusercontent.com/a.png'],
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:image/gif;base64,R0lGODlhAQABAAAAACw='],
    ['localhost outside development', 'http://localhost:3000/a.png'],
  ])('a stored photo on %s is shown as null in every view', (_name, photoUrl) => {
    const row = rowFixture({ photoUrl });
    expect(toWorkerCard(row, TEST_IMAGES).photoUrl).toBeNull();
    expect(toProfileDto(row, TEST_IMAGES).photoUrl).toBeNull();
    expect(toWorkerSummary(row, TEST_IMAGES).photoUrl).toBeNull();
  });

  it('an allowed photo is kept; localhost is kept only under a development policy', () => {
    expect(toWorkerSummary(rowFixture({ photoUrl: GOOGLE_PHOTO }), TEST_IMAGES).photoUrl).toBe(GOOGLE_PHOTO);
    const local = rowFixture({ photoUrl: 'http://localhost:3000/a.png' });
    expect(toWorkerCard(local, imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'development')).photoUrl).toBe('http://localhost:3000/a.png');
  });

  it('a bio stored with a phone (from before the rule) is masked on the card and summary, but not on the owner view (T1705 review)', () => {
    const row = rowFixture({ bio: 'Llámame al 787-555-0100, gracias' });
    expect(toWorkerCard(row, TEST_IMAGES).bio).toBe('Llámame al •••, gracias');
    expect(toWorkerSummary(row, TEST_IMAGES).bio).toBe('Llámame al •••, gracias');
    expect(toProfileDto(row, TEST_IMAGES).bio).toBe('Llámame al 787-555-0100, gracias');
    expect(JSON.stringify(toWorkerCard(row, TEST_IMAGES))).not.toContain('555');
    expect(toWorkerCard(rowFixture({ bio: 'Cinco años, 2019-2023' }), TEST_IMAGES).bio).toBe('Cinco años, 2019-2023');
  });

  it('the bio (T1705) reaches the card, the summary and the owner view, and parses as the card contract', () => {
    const row = rowFixture({ bio: 'Sé de vinos y de mesa.' });
    expect(toWorkerCard(row, TEST_IMAGES).bio).toBe('Sé de vinos y de mesa.');
    expect(toWorkerSummary(row, TEST_IMAGES).bio).toBe('Sé de vinos y de mesa.');
    expect(toProfileDto(row, TEST_IMAGES).bio).toBe('Sé de vinos y de mesa.');
    expect(WorkerCardDto.parse(toWorkerCard(row, TEST_IMAGES)).bio).toBe('Sé de vinos y de mesa.');
    expect(toWorkerCard(rowFixture({ bio: null }), TEST_IMAGES).bio).toBeNull();
  });

  it('toWorkerSummary has exactly the summary keys (no phone, email, towns or verification flag)', () => {
    const leaky = { ...rowFixture(), phone: '+17875550101', email: 'ana@example.com' } as WorkerProfileRow;
    const summary = toWorkerSummary(leaky, TEST_IMAGES);
    expect(Object.keys(summary).sort()).toEqual(['bio', 'cuisineTypes', 'firstName', 'galleryUrls', 'lastInitial', 'photoUrl', 'positions', 'ratingAvg', 'ratingCount', 'userId']);
    expect(JSON.stringify(summary)).not.toContain('7875550101');
    expect(WorkerSummaryDto.parse(summary)).toEqual(summary);
  });

  it('the team summary (T1601) adds only the scheduling preferences: no towns, rate minimum or contact data', () => {
    const leaky = { ...rowFixture(), phone: '+17875550101', email: 'ana@example.com' } as WorkerProfileRow;
    const team = toTeamWorkerSummary(leaky, TEST_IMAGES);
    expect(team.schedule).toEqual({ preferredDays: [1, 3], preferredBands: ['DINNER'], maxHoursPerWeek: 30, minShiftMinutes: 240, maxShiftMinutes: leaky.maxShiftMinutes });
    expect(Object.keys(team).filter((k) => !(k in WorkerSummaryDto.shape))).toEqual(['schedule']);
    const json = JSON.stringify(team);
    expect(json).not.toContain('7875550101');
    expect(json).not.toMatch(/SAN_JUAN|1250|email/);
    expect(TeamWorkerSummaryDto.parse(team)).toEqual(team);
  });
});

describe('gallery photos (T1701)', () => {
  const G2 = 'https://lh3.googleusercontent.com/a/test-photo-2=s96-c';

  it('every view that shows the main photo carries the gallery, in order; disallowed images are dropped', () => {
    const row = rowFixture({ photoUrl: GOOGLE_PHOTO, galleryUrls: [G2, 'https://tracker.example.com/p.gif', GOOGLE_PHOTO] });
    expect(toProfileDto(row, TEST_IMAGES).galleryUrls).toEqual([G2, GOOGLE_PHOTO]);
    expect(toWorkerCard(row, TEST_IMAGES).galleryUrls).toEqual([G2, GOOGLE_PHOTO]);
    expect(toWorkerSummary(row, TEST_IMAGES).galleryUrls).toEqual([G2, GOOGLE_PHOTO]);
    expect(WorkerCardDto.parse(toWorkerCard(row, TEST_IMAGES)).galleryUrls).toEqual([G2, GOOGLE_PHOTO]);
  });

  it('no gallery is an empty list', () => {
    expect(toWorkerCard(rowFixture(), TEST_IMAGES).galleryUrls).toEqual([]);
  });
});

describe('cuisine types in every view (T1700)', () => {
  it('the profile, card and summary carry the stored cuisines', () => {
    const row = rowFixture({ cuisineTypes: ['CRIOLLA', 'MARISCOS', 'BAR'] });
    expect(toProfileDto(row, TEST_IMAGES).cuisineTypes).toEqual(['CRIOLLA', 'MARISCOS', 'BAR']);
    expect(toWorkerCard(row, TEST_IMAGES).cuisineTypes).toEqual(['CRIOLLA', 'MARISCOS', 'BAR']);
    expect(toWorkerSummary(row, TEST_IMAGES).cuisineTypes).toEqual(['CRIOLLA', 'MARISCOS', 'BAR']);
  });

  it('a stored code outside the list is dropped, so the views always fit the contract', () => {
    const row = rowFixture({ cuisineTypes: ['CRIOLLA', 'SUSHI', 'CRIOLLA'] });
    expect(toWorkerCard(row, TEST_IMAGES).cuisineTypes).toEqual(['CRIOLLA']);
    expect(WorkerCardDto.parse(toWorkerCard(row, TEST_IMAGES)).cuisineTypes).toEqual(['CRIOLLA']);
  });
});

describe('E6_worker_card_has_no_phone_email_or_surname', () => {
  const leaky = {
    ...rowFixture(),
    phone: '+17875550101',
    email: 'ana@example.com',
    lastName: 'Rivera',
    surname: 'Rivera',
  } as WorkerProfileRow;

  it('toWorkerCard output and its JSON carry no phone digits, no @ and no surname', () => {
    const card = toWorkerCard(leaky, TEST_IMAGES);
    const json = JSON.stringify(card);
    expect(json).not.toContain('7875550101');
    expect(json).not.toContain('@');
    expect(json).not.toContain('Rivera');
    expect(Object.keys(card).filter((k) => /phone(?!Verified)|email|surname|lastName/i.test(k))).toEqual([]);
    expect(WorkerCardDto.parse(card)).toEqual(card);
  });

  it('toProfileDto output and its JSON carry no phone digits, no @ and no surname', () => {
    const dto = toProfileDto(leaky, TEST_IMAGES);
    const json = JSON.stringify(dto);
    expect(json).not.toContain('7875550101');
    expect(json).not.toContain('@');
    expect(json).not.toContain('Rivera');
    expect(Object.keys(dto).filter((k) => /phone(?!Verified)|email|surname|lastName/i.test(k))).toEqual([]);
    expect(WorkerProfileDto.parse(dto)).toEqual(dto);
  });

  it('adds availability only when windows are passed', () => {
    expect('availability' in toWorkerCard(leaky, TEST_IMAGES)).toBe(false);
    const windows = [{ startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' }];
    expect(toWorkerCard(leaky, TEST_IMAGES, windows).availability).toEqual({ windows });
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
    await expect(getMyProfile(t.prisma, U1, TEST_IMAGES)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('creates, reads back, and keeps phoneVerified and rating untouched on update', async () => {
    const created = await putMyProfile(t.prisma, U1, body({ bio: '  Mesera con experiencia  ', photoUrl: GOOGLE_PHOTO }), TEST_IMAGES);
    expect(created).toMatchObject({ userId: U1, firstName: 'Ana', bio: 'Mesera con experiencia', photoUrl: GOOGLE_PHOTO, discoverable: false });
    expect(created.phoneVerified).toBe(false);
    expect(created.ratingAvg).toBeNull();
    expect(created.ratingCount).toBe(0);

    await t.query(`UPDATE worker_profile SET phone_verified = true, rating_avg = 4.8, rating_count = 5 WHERE user_id = $1`, [U1]);
    const updated = await putMyProfile(t.prisma, U1, body({ firstName: 'Ana M', discoverable: true }), TEST_IMAGES);
    expect(updated).toMatchObject({ firstName: 'Ana M', discoverable: true, phoneVerified: true, ratingAvg: 4.8, ratingCount: 5 });
    expect(updated.photoUrl).toBe(GOOGLE_PHOTO);

    const read = await getMyProfile(t.prisma, U1, TEST_IMAGES);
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
      TEST_IMAGES,
    );
    expect(saved.positions).toEqual(['BUSSER', 'SERVER']);
    expect(saved.townCodes).toEqual(['CAROLINA', 'SAN_JUAN']);
    expect(saved.preferredDays).toEqual([0, 1, 5]);
    expect(saved.preferredBands).toEqual(['DINNER', 'LUNCH']);
    expect(saved.bio).toBeNull();
    expect(saved).toMatchObject({ maxHoursPerWeek: 40, minHourlyCents: 1250, minShiftMinutes: 240, maxShiftMinutes: 480, discoverable: true });
  });

  it('cuisine types (T1700): stored on PUT, read back on GET, kept when omitted, cleared with []', async () => {
    const U5 = '00000000-0000-4000-8000-0000000000e5';
    const created = await putMyProfile(t.prisma, U5, body({ cuisineTypes: ['MARISCOS', 'CRIOLLA'] }), TEST_IMAGES);
    expect(created.cuisineTypes).toEqual(['MARISCOS', 'CRIOLLA']);
    expect((await getMyProfile(t.prisma, U5, TEST_IMAGES)).cuisineTypes).toEqual(['MARISCOS', 'CRIOLLA']);
    // A caller that predates the field (no cuisineTypes in the body) keeps the stored list.
    expect((await putMyProfile(t.prisma, U5, body({ discoverable: true }), TEST_IMAGES)).cuisineTypes).toEqual(['MARISCOS', 'CRIOLLA']);
    expect((await putMyProfile(t.prisma, U5, body({ cuisineTypes: [] }), TEST_IMAGES)).cuisineTypes).toEqual([]);
    // A first PUT without the field starts with none.
    const U6 = '00000000-0000-4000-8000-0000000000e6';
    expect((await putMyProfile(t.prisma, U6, body(), TEST_IMAGES)).cuisineTypes).toEqual([]);
    // The cuisines are not part of marketplace.profile.updated.
    const payloads = (await t.query(`SELECT payload FROM outbox_event WHERE aggregate_id = $1`, [U5])).rows;
    expect(JSON.stringify(payloads)).not.toContain('MARISCOS');
  });

  it('refuses a photo outside the image policy with VALIDATION and keeps the stored one', async () => {
    await putMyProfile(t.prisma, U2, body({ photoUrl: GOOGLE_PHOTO }), TEST_IMAGES);
    for (const photoUrl of ['https://tracker.example.com/pixel.gif', 'http://localhost:3000/a.png']) {
      const err = await putMyProfile(t.prisma, U2, body({ photoUrl }), TEST_IMAGES).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: 'VALIDATION', fields: { photoUrl: 'image host is not allowed' } });
    }
    expect((await getMyProfile(t.prisma, U2, TEST_IMAGES)).photoUrl).toBe(GOOGLE_PHOTO);
    const dev = imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'development');
    expect((await putMyProfile(t.prisma, U2, body({ photoUrl: 'http://localhost:3000/a.png' }), dev)).photoUrl).toBe('http://localhost:3000/a.png');
    // The same stored value read under a non-development policy is shown as null.
    expect((await getMyProfile(t.prisma, U2, TEST_IMAGES)).photoUrl).toBeNull();
    expect((await putMyProfile(t.prisma, U2, body({ photoUrl: null }), TEST_IMAGES)).photoUrl).toBeNull();
  });

  it('every PUT (create and update) enqueues marketplace.profile.updated with ids and flags only (T1208)', async () => {
    const U3 = '00000000-0000-4000-8000-0000000000e3';
    const events = async () =>
      (
        await t.query(
          `SELECT aggregate_id, aggregate_version, tenant_id, payload FROM outbox_event WHERE type = 'marketplace.profile.updated' AND aggregate_id = $1 ORDER BY seq`,
          [U3],
        )
      ).rows as { aggregate_id: string; aggregate_version: number; tenant_id: string | null; payload: unknown }[];

    await putMyProfile(t.prisma, U3, body({ bio: 'Mesera', photoUrl: GOOGLE_PHOTO }), TEST_IMAGES);
    await putMyProfile(t.prisma, U3, body({ discoverable: true }), TEST_IMAGES);
    const rows = await events();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.payload)).toEqual([
      { userId: U3, hasProfile: true, discoverable: false },
      { userId: U3, hasProfile: true, discoverable: true },
    ]);
    expect(rows.every((r) => r.aggregate_id === U3 && r.tenant_id === null)).toBe(true);
    const updatedAt = (await t.query(`SELECT updated_at FROM worker_profile WHERE user_id = $1`, [U3])).rows[0].updated_at as Date;
    expect(rows[1]!.aggregate_version).toBe(profileVersion(updatedAt));
    expect(rows[1]!.aggregate_version).toBeGreaterThanOrEqual(rows[0]!.aggregate_version);
    // No name, bio, photo, towns or phone in the stored event.
    expect(JSON.stringify(rows)).not.toMatch(/Ana|Mesera|googleusercontent|SAN_JUAN|phone/);
  });

  it('a refused PUT writes neither the profile nor the event (same transaction)', async () => {
    const U4 = '00000000-0000-4000-8000-0000000000e4';
    await expect(putMyProfile(t.prisma, U4, body({ photoUrl: 'https://tracker.example.com/p.gif' }), TEST_IMAGES)).rejects.toMatchObject({ code: 'VALIDATION' });
    // A DB-level refusal (CHECK on first_name) rolls the event back with the row.
    await expect(putMyProfile(t.prisma, U4, body({ firstName: 'x'.repeat(61) }), TEST_IMAGES)).rejects.toThrow();
    expect((await t.query(`SELECT count(*)::int AS n FROM worker_profile WHERE user_id = $1`, [U4])).rows).toEqual([{ n: 0 }]);
    expect((await t.query(`SELECT count(*)::int AS n FROM outbox_event WHERE aggregate_id = $1`, [U4])).rows).toEqual([{ n: 0 }]);
  });

  it('stores up to 2 gallery photos in order; absent keeps them; [] clears them; a disallowed host is refused (T1701)', async () => {
    const U5 = '00000000-0000-4000-8000-0000000000e5';
    const G2 = 'https://lh3.googleusercontent.com/a/test-photo-2=s96-c';
    const created = await putMyProfile(t.prisma, U5, body({ photoUrl: GOOGLE_PHOTO, galleryUrls: [G2, GOOGLE_PHOTO] }), TEST_IMAGES);
    expect(created.galleryUrls).toEqual([G2, GOOGLE_PHOTO]);
    expect((await putMyProfile(t.prisma, U5, body({ galleryUrls: [GOOGLE_PHOTO, G2] }), TEST_IMAGES)).galleryUrls).toEqual([GOOGLE_PHOTO, G2]);
    expect((await putMyProfile(t.prisma, U5, body({ bio: 'Mesera' }), TEST_IMAGES)).galleryUrls).toEqual([GOOGLE_PHOTO, G2]);

    const err = await putMyProfile(t.prisma, U5, body({ galleryUrls: ['https://tracker.example.com/p.gif'] }), TEST_IMAGES).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'VALIDATION', fields: { galleryUrls: 'image host is not allowed' } });
    expect((await getMyProfile(t.prisma, U5, TEST_IMAGES)).galleryUrls).toEqual([GOOGLE_PHOTO, G2]);

    expect((await putMyProfile(t.prisma, U5, body({ galleryUrls: [] }), TEST_IMAGES)).galleryUrls).toEqual([]);
    const fresh = await putMyProfile(t.prisma, '00000000-0000-4000-8000-0000000000e6', body(), TEST_IMAGES);
    expect(fresh.galleryUrls).toEqual([]);
  });

  it('profileVersion is updated_at in whole seconds (int4-safe)', () => {
    expect(profileVersion(new Date('2027-01-01T00:00:00.999Z'))).toBe(1798761600);
    expect(profileVersion(new Date('2027-01-01T00:00:01.000Z'))).toBe(1798761601);
  });

  it('rejects minShiftMinutes greater than maxShiftMinutes with VALIDATION', async () => {
    const err = await putMyProfile(t.prisma, U2, body({ minShiftMinutes: 600, maxShiftMinutes: 300 }), TEST_IMAGES).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MarketplaceError);
    expect(err).toMatchObject({ code: 'VALIDATION', message: 'minShiftMinutes must be <= maxShiftMinutes' });
  });
});
