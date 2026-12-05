// T1705: the worker bio on the worker DTOs, the restaurant description on PostingDto, and the team-profiles body.
import { describe, expect, it } from 'vitest';
import { PostingDto, WorkerCardDto, WorkerSummariesBody, WorkerSummaryDto } from './marketplace';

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
