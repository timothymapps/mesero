import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IMAGE_URL_HOSTS,
  ImageUrl,
  imageUrlPolicy,
  imageUrlSchema,
  isAllowedImageUrl,
  isImageUrlShape,
  safeImageUrl,
} from './image-url';
import { MatchDto, OfferDto, PutProfileBody, WorkerSummaryDto } from './api/marketplace';
import { UpdateRestaurantInput } from './api/core';

const GOOGLE = 'https://lh3.googleusercontent.com/a/ACg8ocK-photo=s96-c';
const prod = imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'production');
const dev = imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'development');
const test = imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'test');

describe('isAllowedImageUrl', () => {
  it('accepts https on an allowed host', () => {
    expect(isAllowedImageUrl(GOOGLE, prod)).toBe(true);
    expect(isAllowedImageUrl('https://LH3.googleusercontent.com/x.png', prod)).toBe(true);
  });

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['javascript: with a host-looking body', 'javascript://lh3.googleusercontent.com/%0aalert(1)'],
    ['data:', 'data:image/png;base64,iVBORw0KGgo='],
    ['http on an allowed host', 'http://lh3.googleusercontent.com/a.png'],
    ['unknown host', 'https://tracker.example.com/pixel.gif'],
    ['lookalike suffix', 'https://lh3.googleusercontent.com.evil.example/a.png'],
    ['lookalike prefix', 'https://evil-lh3.googleusercontent.com/a.png'],
    ['credentials', 'https://user:pw@lh3.googleusercontent.com/a.png'],
    ['userinfo trick', 'https://lh3.googleusercontent.com@evil.example/a.png'],
    ['non-default port', 'https://lh3.googleusercontent.com:8443/a.png'],
    ['protocol-relative', '//lh3.googleusercontent.com/a.png'],
    ['relative', '/a.png'],
    ['leading space', ' https://lh3.googleusercontent.com/a.png'],
    ['embedded newline', 'https://lh3.googleusercontent.com/a\n.png'],
    ['backslash', 'https:\\\\lh3.googleusercontent.com\\a.png'],
    ['empty', ''],
    ['too long', `https://lh3.googleusercontent.com/${'a'.repeat(2100)}`],
  ])('rejects %s', (_name, url) => {
    expect(isAllowedImageUrl(url, prod)).toBe(false);
    expect(isAllowedImageUrl(url, dev)).toBe(false);
  });

  it('rejects non-strings', () => {
    expect(isAllowedImageUrl(null, prod)).toBe(false);
    expect(isAllowedImageUrl(undefined, prod)).toBe(false);
    expect(isAllowedImageUrl(42, prod)).toBe(false);
  });

  it('allows http://localhost on any port only in development', () => {
    for (const url of ['http://localhost:3000/photo.png', 'http://localhost/photo.png', 'https://localhost:4000/a.webp']) {
      expect(isAllowedImageUrl(url, dev)).toBe(true);
      expect(isAllowedImageUrl(url, prod)).toBe(false);
      expect(isAllowedImageUrl(url, test)).toBe(false);
    }
    expect(isAllowedImageUrl('ftp://localhost/a.png', dev)).toBe(false);
  });

  it('uses the configured host list (exact host names)', () => {
    const p = imageUrlPolicy(['abc123.public.blob.vercel-storage.com'], 'production');
    expect(isAllowedImageUrl('https://abc123.public.blob.vercel-storage.com/photos/x.webp', p)).toBe(true);
    expect(isAllowedImageUrl(GOOGLE, p)).toBe(false);
    expect(isAllowedImageUrl('https://other.public.blob.vercel-storage.com/x.webp', p)).toBe(false);
    expect(isAllowedImageUrl(GOOGLE, imageUrlPolicy([], 'production'))).toBe(false);
  });
});

describe('safeImageUrl', () => {
  it('returns the value when allowed, null otherwise', () => {
    expect(safeImageUrl(GOOGLE, prod)).toBe(GOOGLE);
    expect(safeImageUrl('https://tracker.example.com/p.gif', prod)).toBeNull();
    expect(safeImageUrl(null, prod)).toBeNull();
    expect(safeImageUrl(undefined, prod)).toBeNull();
  });
});

describe('ImageUrl (env-free input shape)', () => {
  it('accepts https and localhost, trims', () => {
    expect(ImageUrl.parse(`  ${GOOGLE} `)).toBe(GOOGLE);
    expect(isImageUrlShape('https://any.example/a.png')).toBe(true);
    expect(isImageUrlShape('http://localhost:3000/a.png')).toBe(true);
  });

  it.each(['javascript:alert(1)', 'data:image/png;base64,AAAA', 'http://example.com/a.png', 'not a url', 'https://u:p@example.com/a.png'])(
    'rejects %s',
    (url) => {
      expect(ImageUrl.safeParse(url).success).toBe(false);
    },
  );

  it('is applied to PutProfileBody.photoUrl and UpdateRestaurantInput.logoUrl', () => {
    const profile = { firstName: 'Ana', lastInitial: 'R', bio: null, positions: [], townCodes: [], preferredDays: [], preferredBands: [], maxHoursPerWeek: null, minHourlyCents: null, minShiftMinutes: null, maxShiftMinutes: null, discoverable: false };
    expect(PutProfileBody.safeParse({ ...profile, photoUrl: GOOGLE }).success).toBe(true);
    expect(PutProfileBody.safeParse({ ...profile, photoUrl: null }).success).toBe(true);
    expect(PutProfileBody.safeParse({ ...profile, photoUrl: 'javascript:alert(1)' }).success).toBe(false);
    const id = 'b3f1c1de-1111-4a4a-9c9c-000000000001';
    expect(UpdateRestaurantInput.safeParse({ restaurantId: id, version: 1, logoUrl: GOOGLE }).success).toBe(true);
    expect(UpdateRestaurantInput.safeParse({ restaurantId: id, version: 1, logoUrl: 'data:image/gif;base64,R0lGOD' }).success).toBe(false);
  });
});

describe('imageUrlSchema (full rule for services)', () => {
  it('applies the host list and the localhost switch', () => {
    expect(imageUrlSchema(prod).safeParse(GOOGLE).success).toBe(true);
    expect(imageUrlSchema(prod).safeParse('https://tracker.example.com/p.gif').success).toBe(false);
    expect(imageUrlSchema(prod).safeParse('http://localhost:3000/a.png').success).toBe(false);
    expect(imageUrlSchema(dev).safeParse('http://localhost:3000/a.png').success).toBe(true);
  });
});

describe('worker summary on offers and matches', () => {
  const id = 'b3f1c1de-1111-4a4a-9c9c-000000000001';
  const T0 = '2027-01-15T22:00:00.000Z';
  const offer = { id, postingId: id, kind: 'APPLICATION', restaurantId: id, workerUserId: id, status: 'APPLIED', hourlyRateCents: 1500, tipPolicy: 'POOLED', message: null, expiresAt: T0 };
  const match = { id, offerId: id, postingId: id, restaurantId: id, workerUserId: id, shiftId: null, status: 'CONFIRMED', startAt: T0, endAt: T0, hourlyRateCents: 1500 };
  const worker = { userId: id, firstName: 'Ana', lastInitial: 'R', photoUrl: null, positions: ['SERVER'], cuisineTypes: ['CRIOLLA'], ratingAvg: 4.5, ratingCount: 2 };

  it('an old producer without `worker` still parses (default null)', () => {
    expect(OfferDto.parse(offer).worker).toBeNull();
    expect(MatchDto.parse(match).worker).toBeNull();
  });

  it('carries the summary and strips anything else', () => {
    const parsed = OfferDto.parse({ ...offer, worker: { ...worker, phoneE164: '+17875550100', email: 'a@b.c', townCodes: ['PONCE'], phoneVerified: true } });
    expect(Object.keys(parsed.worker ?? {}).sort()).toEqual(['cuisineTypes', 'firstName', 'lastInitial', 'photoUrl', 'positions', 'ratingAvg', 'ratingCount', 'userId']);
    expect(MatchDto.parse({ ...match, worker }).worker).toEqual(worker);
    expect(Object.keys(WorkerSummaryDto.shape).sort()).toEqual(['bio', 'cuisineTypes', 'firstName', 'galleryUrls', 'lastInitial', 'photoUrl', 'positions', 'ratingAvg', 'ratingCount', 'userId']);
  });
});
