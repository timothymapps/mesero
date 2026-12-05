// T1701: worker gallery, restaurant photos and menu in the contracts. Lists are bounded (2 gallery photos, 2 place
// photos, 1 menu), inputs check the image URL shape, and every new field is optional so older producers still parse.
import { describe, expect, it } from 'vitest';
import { RestaurantPublicDto, UpdateRestaurantInput } from './api/core';
import { PostingDto, PutProfileBody, WorkerCardDto, WorkerProfileDto, WorkerSummaryDto } from './api/marketplace';
import { EVENT_PAYLOADS } from './events';
import { DEFAULT_IMAGE_URL_HOSTS, imageUrlPolicy, MAX_GALLERY_PHOTOS, MAX_PLACE_PHOTOS, safeImageUrls } from './image-url';

const id = 'b3f1c1de-1111-4a4a-9c9c-000000000001';
const A = 'https://app.mesero.test/api/images/gallery/00000000-0000-4000-8000-000000000001';
const B = 'https://app.mesero.test/api/images/gallery/00000000-0000-4000-8000-000000000002';
const C = 'https://app.mesero.test/api/images/gallery/00000000-0000-4000-8000-000000000003';
const MENU = 'https://app.mesero.test/api/images/menus/00000000-0000-4000-8000-000000000004';

const profileBody = {
  firstName: 'Ana',
  lastInitial: 'R',
  bio: null,
  photoUrl: null,
  positions: [],
  townCodes: [],
  preferredDays: [],
  preferredBands: [],
  maxHoursPerWeek: null,
  minHourlyCents: null,
  minShiftMinutes: null,
  maxShiftMinutes: null,
  discoverable: false,
};
const profileDto = { ...profileBody, userId: id, phoneVerified: false, ratingAvg: null, ratingCount: 0 };
const restaurantDto = { id, name: 'X', slug: 'x-1', townCode: 'PONCE', description: null, logoUrl: null, tipPolicy: 'NONE', tipNote: null, isListed: true, version: 1 };
const event = { restaurantId: id, name: 'X', slug: 'x-1', townCode: 'PONCE', description: null, logoUrl: null, tipPolicy: 'NONE', tipNote: null, isListed: true, version: 1 };

describe('T1701 limits', () => {
  it('are 2 gallery photos and 2 place photos', () => {
    expect(MAX_GALLERY_PHOTOS).toBe(2);
    expect(MAX_PLACE_PHOTOS).toBe(2);
  });
});

describe('PutProfileBody.galleryUrls', () => {
  it('accepts up to 2 image URLs, in order; absent keeps the stored list', () => {
    expect(PutProfileBody.parse({ ...profileBody, galleryUrls: [B, A] }).galleryUrls).toEqual([B, A]);
    expect(PutProfileBody.parse({ ...profileBody, galleryUrls: [] }).galleryUrls).toEqual([]);
    expect(PutProfileBody.parse(profileBody).galleryUrls).toBeUndefined();
  });

  it('refuses a 3rd photo, a repeated photo and non-image URLs', () => {
    expect(PutProfileBody.safeParse({ ...profileBody, galleryUrls: [A, B, C] }).success).toBe(false);
    expect(PutProfileBody.safeParse({ ...profileBody, galleryUrls: [A, A] }).success).toBe(false);
    expect(PutProfileBody.safeParse({ ...profileBody, galleryUrls: ['javascript:alert(1)'] }).success).toBe(false);
    expect(PutProfileBody.safeParse({ ...profileBody, galleryUrls: ['http://example.com/a.png'] }).success).toBe(false);
  });
});

describe('worker DTOs', () => {
  it('WorkerProfileDto, WorkerCardDto and WorkerSummaryDto carry galleryUrls (optional for older responses)', () => {
    expect(WorkerProfileDto.parse({ ...profileDto, galleryUrls: [A] }).galleryUrls).toEqual([A]);
    expect(WorkerProfileDto.parse(profileDto).galleryUrls).toBeUndefined();
    const card = { userId: id, firstName: 'Ana', lastInitial: 'R', photoUrl: A, positions: [], townCodes: [], ratingAvg: null, ratingCount: 0, phoneVerified: true };
    expect(WorkerCardDto.parse({ ...card, galleryUrls: [A, B] }).galleryUrls).toEqual([A, B]);
    expect(WorkerSummaryDto.parse({ ...card, galleryUrls: [B] }).galleryUrls).toEqual([B]);
    expect(WorkerCardDto.safeParse({ ...card, galleryUrls: [A, B, C] }).success).toBe(false);
  });
});

describe('restaurant photos and menu', () => {
  it('UpdateRestaurantInput accepts up to 2 place photos and one menu (null clears it)', () => {
    const base = { restaurantId: id, version: 1 };
    expect(UpdateRestaurantInput.safeParse({ ...base, placePhotoUrls: [A, B], menuUrl: MENU }).success).toBe(true);
    expect(UpdateRestaurantInput.safeParse({ ...base, placePhotoUrls: [], menuUrl: null }).success).toBe(true);
    expect(UpdateRestaurantInput.safeParse({ ...base, placePhotoUrls: [A, B, C] }).success).toBe(false);
    expect(UpdateRestaurantInput.safeParse({ ...base, placePhotoUrls: [A, A] }).success).toBe(false);
    expect(UpdateRestaurantInput.safeParse({ ...base, menuUrl: [MENU, MENU] }).success).toBe(false);
    expect(UpdateRestaurantInput.safeParse({ ...base, menuUrl: 'data:image/gif;base64,R0lGOD' }).success).toBe(false);
  });

  it('RestaurantPublicDto and PostingDto.restaurant carry placePhotoUrls and menuUrl, optional for older responses', () => {
    expect(RestaurantPublicDto.parse({ ...restaurantDto, placePhotoUrls: [A], menuUrl: MENU })).toMatchObject({ placePhotoUrls: [A], menuUrl: MENU });
    expect(RestaurantPublicDto.parse(restaurantDto).placePhotoUrls).toBeUndefined();
    expect(RestaurantPublicDto.safeParse({ ...restaurantDto, placePhotoUrls: [A, B, C] }).success).toBe(false);
    const restaurant = { id, name: 'X', slug: 'x-1', townCode: 'PONCE', logoUrl: null, ratingAvg: null, tipPolicy: 'NONE', tipNote: null };
    expect(PostingDto.shape.restaurant.parse({ ...restaurant, placePhotoUrls: [A, B], menuUrl: null })).toMatchObject({ placePhotoUrls: [A, B], menuUrl: null });
    expect(PostingDto.shape.restaurant.parse(restaurant).menuUrl).toBeUndefined();
  });

  it('core.restaurant.updated: the fields are additive (an event without them still parses)', () => {
    const payload = EVENT_PAYLOADS['core.restaurant.updated'];
    expect(payload.parse(event)).not.toHaveProperty('placePhotoUrls');
    expect(payload.parse({ ...event, placePhotoUrls: [A], menuUrl: MENU })).toMatchObject({ placePhotoUrls: [A], menuUrl: MENU });
    expect(payload.safeParse({ ...event, placePhotoUrls: [A, B, C] }).success).toBe(false);
  });

  it('no restaurant DTO or event carries an address line', () => {
    expect(Object.keys(RestaurantPublicDto.shape)).not.toContain('addressLine');
    expect(Object.keys(PostingDto.shape.restaurant.shape)).not.toContain('addressLine');
    expect(payloadKeys()).not.toContain('addressLine');
  });
});

describe('safeImageUrls', () => {
  it('keeps the allowed images in order and drops the rest', () => {
    const policy = imageUrlPolicy([...DEFAULT_IMAGE_URL_HOSTS, 'app.mesero.test'], 'production');
    expect(safeImageUrls([B, 'https://tracker.example.com/p.gif', A], policy)).toEqual([B, A]);
    expect(safeImageUrls(null, policy)).toEqual([]);
  });
});

function payloadKeys(): string[] {
  const shape = (EVENT_PAYLOADS['core.restaurant.updated'] as unknown as { shape: Record<string, unknown> }).shape;
  return Object.keys(shape);
}
