// T1705: the worker bio on the worker DTOs, the restaurant description on PostingDto, and the team-profiles body.
import { describe, expect, it } from 'vitest';
import { PostingDto, PutProfileBody, WorkerCardDto, WorkerSummariesBody, WorkerSummaryDto } from './marketplace';
import { BIO_PHONE_MESSAGE } from '../phone-text';

const id = 'b3f1c1de-1111-4a4a-9c9c-000000000001';
const T0 = '2027-01-15T22:00:00.000Z';
const T1 = '2027-01-16T02:00:00.000Z';

const card = {
  userId: id,
  firstName: 'Ana',
  lastInitial: 'R',
  photoUrl: null,
  positions: ['SERVER'],
  townCodes: ['CAROLINA'],
  ratingAvg: null,
  ratingCount: 0,
  phoneVerified: true,
};

const posting = (restaurant: Record<string, unknown>) => ({
  id,
  restaurant: {
    id,
    name: 'La Placita',
    slug: 'la-placita',
    townCode: 'SAN_JUAN',
    logoUrl: null,
    ratingAvg: null,
    tipPolicy: 'POOLED',
    tipNote: null,
    ...restaurant,
  },
  positionCode: 'BARTENDER',
  startAt: T0,
  endAt: T1,
  hourlyRateCents: 1500,
  estimatedPayCents: 6000,
  tipPolicy: 'POOLED',
  tipNote: null,
  note: null,
  status: 'OPEN',
});

describe('worker bio (T1705)', () => {
  it('WorkerCardDto keeps a bio, a null bio, and parses an older response without one', () => {
    expect(WorkerCardDto.parse({ ...card, bio: 'Trabajo en cocina desde 2019.' }).bio).toBe('Trabajo en cocina desde 2019.');
    expect(WorkerCardDto.parse({ ...card, bio: null }).bio).toBeNull();
    expect(WorkerCardDto.parse(card).bio).toBeUndefined();
  });

  it('caps the bio at 1000 characters, as the profile does', () => {
    expect(WorkerCardDto.safeParse({ ...card, bio: 'x'.repeat(1000) }).success).toBe(true);
    expect(WorkerCardDto.safeParse({ ...card, bio: 'x'.repeat(1001) }).success).toBe(false);
  });

  it('WorkerSummaryDto carries the bio the restaurant sees on offers and the team page', () => {
    const summary = WorkerSummaryDto.parse({ ...card, bio: 'Sé de vinos.', cuisineTypes: [], ratingAvg: null, ratingCount: 0 });
    expect(summary.bio).toBe('Sé de vinos.');
    expect(WorkerSummaryDto.safeParse({ ...card, bio: 'x'.repeat(1001) }).success).toBe(false);
  });
});

describe('restaurant description (T1705)', () => {
  it('PostingDto.restaurant keeps a description, a null one, and parses an older response without one', () => {
    expect(PostingDto.parse(posting({ description: 'Cocina criolla desde 1990.' })).restaurant.description).toBe('Cocina criolla desde 1990.');
    expect(PostingDto.parse(posting({ description: null })).restaurant.description).toBeNull();
    expect(PostingDto.parse(posting({})).restaurant.description).toBeUndefined();
  });

  it('caps the description at 2000 characters, as Core does', () => {
    expect(PostingDto.safeParse(posting({ description: 'x'.repeat(2000) })).success).toBe(true);
    expect(PostingDto.safeParse(posting({ description: 'x'.repeat(2001) })).success).toBe(false);
  });
});

describe('WorkerSummariesBody (T1705)', () => {
  it('takes a restaurant and 1 to 200 member ids', () => {
    expect(WorkerSummariesBody.safeParse({ restaurantId: id, userIds: [id] }).success).toBe(true);
    const many = Array.from({ length: 200 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(WorkerSummariesBody.safeParse({ restaurantId: id, userIds: many }).success).toBe(true);
    expect(WorkerSummariesBody.safeParse({ restaurantId: id, userIds: [...many, id] }).success).toBe(false);
  });

  it('refuses an empty list, a missing restaurant and an empty or over-long id', () => {
    expect(WorkerSummariesBody.safeParse({ restaurantId: id, userIds: [] }).success).toBe(false);
    expect(WorkerSummariesBody.safeParse({ userIds: [id] }).success).toBe(false);
    expect(WorkerSummariesBody.safeParse({ restaurantId: id, userIds: [''] }).success).toBe(false);
    expect(WorkerSummariesBody.safeParse({ restaurantId: id, userIds: ['x'.repeat(65)] }).success).toBe(false);
  });
});

describe('bio on save refuses phone numbers (T1705 review)', () => {
  const body = {
    firstName: 'Ana',
    lastInitial: 'R',
    positions: ['SERVER'],
    townCodes: ['SAN_JUAN'],
    preferredDays: [],
    preferredBands: [],
    maxHoursPerWeek: null,
    minHourlyCents: null,
    minShiftMinutes: null,
    maxShiftMinutes: null,
    discoverable: true,
  };

  it('PutProfileBody refuses a bio with a phone number, with the es-PR message on the bio field', () => {
    const res = PutProfileBody.safeParse({ ...body, bio: 'Llámame al 787-555-0100' });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]?.path).toEqual(['bio']);
    expect(res.error?.issues[0]?.message).toBe(BIO_PHONE_MESSAGE);
  });

  it('PutProfileBody accepts a normal bio, years and null', () => {
    expect(PutProfileBody.safeParse({ ...body, bio: 'Cinco años en cocina, 2019-2023.' }).success).toBe(true);
    expect(PutProfileBody.safeParse({ ...body, bio: null }).success).toBe(true);
  });

  it('the output DTOs still parse a stored bio with a phone (masked by the mappers, never refused)', () => {
    expect(WorkerCardDto.safeParse({ ...card, bio: 'Tel 787-555-0100' }).success).toBe(true);
    expect(WorkerSummaryDto.safeParse({ ...card, bio: 'Tel 787-555-0100', cuisineTypes: [], ratingAvg: null, ratingCount: 0 }).success).toBe(true);
  });
});
