// "Tipos de cocina" (T1700): one list for restaurants and workers, at most 5, known values only.
import { describe, expect, it } from 'vitest';
import * as c from './index';

const id = 'b3f1c1de-1111-4a4a-9c9c-000000000001';
const T0 = '2027-01-15T22:00:00.000Z';
const T1 = '2027-01-16T02:00:00.000Z';
const FIVE = ['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION', 'ITALIANA'] as const;
const SIX = [...FIVE, 'MEXICANA'];

const profile = {
  firstName: 'Ana', lastInitial: 'R', bio: null, photoUrl: null, positions: ['SERVER'], townCodes: ['PONCE'],
  preferredDays: [], preferredBands: [], maxHoursPerWeek: null, minHourlyCents: null, minShiftMinutes: null,
  maxShiftMinutes: null, discoverable: true,
};
const restaurantEvent = {
  restaurantId: id, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', description: null, logoUrl: null,
  tipPolicy: 'POOLED', tipNote: null, isListed: true, version: 2,
};
const card = { userId: id, firstName: 'Ana', lastInitial: 'R', photoUrl: null, positions: ['SERVER'], townCodes: ['PONCE'], ratingAvg: null, ratingCount: 0, phoneVerified: false };

describe('CuisineType (T1700)', () => {
  it('has the 15 cuisines of the M17 list', () => {
    expect(c.CuisineType.options).toEqual([
      'CRIOLLA', 'TIPICA', 'ASIATICA', 'ITALIANA', 'MEXICANA', 'MARISCOS', 'PARRILLA', 'AMERICANA', 'MEDITERRANEA',
      'VEGETARIANA', 'PANADERIA', 'DESAYUNOS', 'BAR', 'ELEGANTE', 'FUSION',
    ]);
    expect(c.MAX_CUISINE_TYPES).toBe(5);
  });

  it('CuisineTypes accepts up to 5 and refuses a 6th, an unknown value and a repeat', () => {
    expect(c.CuisineTypes.safeParse([]).success).toBe(true);
    expect(c.CuisineTypes.safeParse([...FIVE]).success).toBe(true);
    expect(c.CuisineTypes.safeParse(SIX).success).toBe(false);
    expect(c.CuisineTypes.safeParse(['CRIOLLA', 'SUSHI']).success).toBe(false);
    expect(c.CuisineTypes.safeParse(['criolla']).success).toBe(false);
    expect(c.CuisineTypes.safeParse(['BAR', 'BAR']).success).toBe(false);
  });

  it('knownCuisineTypes cleans a stored text[] so it always fits CuisineTypes', () => {
    expect(c.knownCuisineTypes(['BAR', 'SUSHI', 'BAR', 'criolla'])).toEqual(['BAR']);
    expect(c.knownCuisineTypes([...SIX])).toEqual([...FIVE]);
    expect(c.CuisineTypes.safeParse(c.knownCuisineTypes([...SIX, 'X', 'BAR'])).success).toBe(true);
  });

  it('PutProfileBody: cuisineTypes is optional, max 5, known values only', () => {
    const omitted = c.PutProfileBody.parse(profile);
    expect(omitted.cuisineTypes).toBeUndefined();
    expect(c.PutProfileBody.parse({ ...profile, cuisineTypes: [...FIVE] }).cuisineTypes).toEqual(FIVE);
    expect(c.PutProfileBody.safeParse({ ...profile, cuisineTypes: SIX }).success).toBe(false);
    expect(c.PutProfileBody.safeParse({ ...profile, cuisineTypes: ['PIZZA'] }).success).toBe(false);
  });

  it('restaurant inputs: optional on update, [] by default on create, max 5', () => {
    expect(c.UpdateRestaurantInput.parse({ restaurantId: id, version: 1 }).cuisineTypes).toBeUndefined();
    expect(c.UpdateRestaurantInput.safeParse({ restaurantId: id, version: 1, cuisineTypes: SIX }).success).toBe(false);
    expect(c.UpdateRestaurantInput.safeParse({ restaurantId: id, version: 1, cuisineTypes: ['NOPE'] }).success).toBe(false);
    expect(c.CreateRestaurantInput.parse({ name: 'X', townCode: 'PONCE' }).cuisineTypes).toEqual([]);
    expect(c.CreateRestaurantInput.parse({ name: 'X', townCode: 'PONCE', cuisineTypes: ['BAR'] }).cuisineTypes).toEqual(['BAR']);
    expect(c.CreateRestaurantInput.safeParse({ name: 'X', townCode: 'PONCE', cuisineTypes: SIX }).success).toBe(false);
  });

  it('core.restaurant.updated: the field is optional and additive', () => {
    const schema = c.EVENT_PAYLOADS['core.restaurant.updated'];
    expect(schema.parse(restaurantEvent)).not.toHaveProperty('cuisineTypes');
    expect(schema.parse({ ...restaurantEvent, cuisineTypes: ['CRIOLLA'] }).cuisineTypes).toEqual(['CRIOLLA']);
    expect(schema.safeParse({ ...restaurantEvent, cuisineTypes: SIX }).success).toBe(false);
    expect(schema.safeParse({ ...restaurantEvent, cuisineTypes: ['SUSHI'] }).success).toBe(false);
  });

  it('response DTOs default to [] when an older service leaves the field out', () => {
    expect(c.WorkerCardDto.parse(card).cuisineTypes).toEqual([]);
    expect(c.WorkerSummaryDto.parse(card).cuisineTypes).toEqual([]);
    expect(c.WorkerCardDto.parse({ ...card, cuisineTypes: ['BAR'] }).cuisineTypes).toEqual(['BAR']);
    expect(c.WorkerProfileDto.parse({ ...profile, userId: id, phoneVerified: false, ratingAvg: null, ratingCount: 0 }).cuisineTypes).toEqual([]);
    const publicDto = { id, name: 'X', slug: 'x-1', townCode: 'PONCE', description: null, logoUrl: null, tipPolicy: 'NONE', tipNote: null, isListed: true, version: 1 };
    expect(c.RestaurantPublicDto.parse(publicDto).cuisineTypes).toEqual([]);
    expect(c.RestaurantPublicDto.safeParse({ ...publicDto, cuisineTypes: SIX }).success).toBe(false);
    const posting = {
      id, positionCode: 'COOK', startAt: T0, endAt: T1, hourlyRateCents: 1500, estimatedPayCents: 6000, tipPolicy: 'NONE',
      tipNote: null, note: null, status: 'OPEN',
      restaurant: { id, name: 'X', slug: 'x-1', townCode: 'PONCE', logoUrl: null, ratingAvg: null, tipPolicy: 'NONE', tipNote: null },
    };
    expect(c.PostingDto.parse(posting).restaurant.cuisineTypes).toEqual([]);
    expect(c.PostingDto.parse({ ...posting, restaurant: { ...posting.restaurant, cuisineTypes: ['MARISCOS'] } }).restaurant.cuisineTypes).toEqual(['MARISCOS']);
  });
});

describe('cuisine filters (T1703)', () => {
  it('GigsQuery and SearchWorkersQuery take one known cuisine, optional', () => {
    expect(c.GigsQuery.parse({}).cuisineType).toBeUndefined();
    expect(c.GigsQuery.parse({ cuisineType: 'CRIOLLA' }).cuisineType).toBe('CRIOLLA');
    expect(c.GigsQuery.safeParse({ cuisineType: 'PIZZA' }).success).toBe(false);
    expect(c.GigsQuery.safeParse({ cuisineType: ['CRIOLLA', 'BAR'] }).success).toBe(false);
    const search = { restaurantId: id };
    expect(c.SearchWorkersQuery.parse(search).cuisineType).toBeUndefined();
    expect(c.SearchWorkersQuery.parse({ ...search, cuisineType: 'MARISCOS' }).cuisineType).toBe('MARISCOS');
    expect(c.SearchWorkersQuery.safeParse({ ...search, cuisineType: 'SUSHI' }).success).toBe(false);
  });
});
