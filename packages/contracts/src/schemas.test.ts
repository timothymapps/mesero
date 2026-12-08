import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as c from './index';

const T0 = '2027-01-15T22:00:00.000Z';
const T1 = '2027-01-16T02:00:00.000Z';
const id = 'b3f1c1de-1111-4a4a-9c9c-000000000001';

const restaurant = {
  id, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: 4.5,
  tipPolicy: 'POOLED', tipNote: 'Pozo común, dividido por horas',
};

/** [schema, valid sample, invalid sample] */
const cases: [string, z.ZodTypeAny, unknown, unknown][] = [
  ['Problem', c.Problem, { type: 'about:blank', title: 'Conflict', status: 409, code: 'OCCUPIED' }, { type: 'x', title: 'x', status: 200, code: 'OCCUPIED' }],
  ['PageQuery', c.PageQuery, { limit: '50' }, { limit: '101' }],
  ['CreateContactGrantBody', c.ContactGrantBody, { restaurantId: id, workerUserId: id, reason: 'BOOKING', sourceId: id }, { restaurantId: id, workerUserId: id, reason: 'HIRE', sourceId: id }],
  ['RevokeContactGrantBody', c.ContactGrantBody, { grantId: id, revoke: true }, { grantId: id, revoke: false }],
  ['MembershipDto', c.MembershipDto, { id, userId: id, restaurantId: id, role: 'STAFF', status: 'ACTIVE', engagement: 'GIG' }, { id, userId: id, restaurantId: id, role: 'BOSS', status: 'ACTIVE', engagement: 'GIG' }],
  ['RestaurantPublicDto', c.RestaurantPublicDto, { id, name: 'X', slug: 'x-1', townCode: 'PONCE', description: null, logoUrl: null, tipPolicy: 'NONE', tipNote: null, isListed: true, version: 1 }, { id, name: 'X', slug: 'x-1', townCode: 'ATLANTIS', description: null, logoUrl: null, tipPolicy: 'NONE', tipNote: null, isListed: true, version: 1 }],
  ['UpdateRestaurantInput', c.UpdateRestaurantInput, { restaurantId: id, version: 2, tipPolicy: 'POOLED', tipNote: 'ok' }, { restaurantId: id, version: 2, tipNote: 'x'.repeat(281) }],
  ['ContactRevealDto', c.ContactRevealDto, { workerUserId: id, displayName: 'Ana R.', phoneE164: '+17875550100', revealedAt: T0 }, { workerUserId: id, displayName: 'Ana R.', phoneE164: '787-555-0100', revealedAt: T0 }],
  ['ShiftDto', c.ShiftDto, { id, restaurantId: id, staffId: null, userId: null, staffName: null, positionId: id, positionCode: 'SERVER', startAt: T0, endAt: T1, status: 'PUBLISHED', source: 'GIG', hourlyRateCents: 1500, note: null, version: 1 }, { id, restaurantId: id, staffId: null, userId: null, staffName: null, positionId: id, positionCode: 'SERVER', startAt: T0, endAt: T1, status: 'OPEN', source: 'GIG', hourlyRateCents: 1500, note: null, version: 1 }],
  ['HoursQuery', c.HoursQuery, { restaurantId: id, from: T0, to: T1, staffId: id }, { restaurantId: id, from: T0 }],
  ['HoursQuery (from is not an ISO datetime)', c.HoursQuery, { restaurantId: id, from: T0, to: T1 }, { restaurantId: id, from: 'yesterday', to: T1 }],
  ['CreateShiftBody', c.CreateShiftBody, { restaurantId: id, positionId: id, startAt: T0, endAt: T1 }, { restaurantId: id, positionId: id, startAt: T0, endAt: T1, source: 'GIG' }],
  ['CreateShiftBody (end before start)', c.CreateShiftBody, { restaurantId: id, positionId: id, startAt: T0, endAt: T1, source: 'GIG', hourlyRateCents: 1200 }, { restaurantId: id, positionId: id, startAt: T1, endAt: T0 }],
  ['AssignShiftBody', c.AssignShiftBody, { version: 3, userId: id }, { version: 3, userId: id, staffId: id }],
  ['ReserveOccupancyBody', c.ReserveOccupancyBody, { userId: id, restaurantId: id, startAt: T0, endAt: T1, ttlSeconds: 300 }, { userId: id, restaurantId: id, startAt: T0, endAt: T1, ttlSeconds: 601 }],
  ['CheckManyBody', c.CheckManyBody, { items: [{ userId: id, startAt: T0, endAt: T1 }] }, { items: Array.from({ length: 51 }, () => ({ userId: id, startAt: T0, endAt: T1 })) }],
  ['AvailabilityRuleInput weekly', c.AvailabilityRuleInput, { kind: 'WEEKLY', weekday: 4, startMinute: 1020, endMinute: 1440 }, { kind: 'WEEKLY', weekday: 7, startMinute: 0, endMinute: 60 }],
  ['AvailabilityRuleInput one-off', c.AvailabilityRuleInput, { kind: 'ONE_OFF', startAt: T0, endAt: T1 }, { kind: 'MONTHLY', startAt: T0, endAt: T1 }],
  ['WorkerCardDto', c.WorkerCardDto, { userId: id, firstName: 'Ana', lastInitial: 'R', photoUrl: null, positions: ['SERVER'], townCodes: ['CAROLINA'], ratingAvg: null, ratingCount: 0, phoneVerified: true }, { userId: id, firstName: 'Ana', lastInitial: 'Rivera', photoUrl: null, positions: ['SERVER'], townCodes: ['CAROLINA'], ratingAvg: null, ratingCount: 0, phoneVerified: true }],
  ['PostingDto', c.PostingDto, { id, restaurant, positionCode: 'BARTENDER', startAt: T0, endAt: T1, hourlyRateCents: 1500, estimatedPayCents: 6000, tipPolicy: 'POOLED', tipNote: null, note: null, status: 'OPEN' }, { id, restaurant, positionCode: 'BARTENDER', startAt: T0, endAt: T1, hourlyRateCents: 15.5, estimatedPayCents: 6000, tipPolicy: 'POOLED', tipNote: null, note: null, status: 'OPEN' }],
  ['CreatePostingBody', c.CreatePostingBody, { restaurantId: id, positionCode: 'COOK', startAt: T0, endAt: T1, hourlyRateCents: 1400 }, { restaurantId: id, positionCode: 'COOK', startAt: T0, endAt: T1, hourlyRateCents: 0 }],
  ['RespondOfferBody', c.RespondOfferBody, { action: 'ACCEPT' }, { action: 'MAYBE' }],
  ['CompleteMatchBody', c.CompleteMatchBody, { confirmedMinutes: 230, adjustmentReason: 'Salió temprano' }, { confirmedMinutes: 230 }],
  ['CreateRatingBody', c.CreateRatingBody, { matchId: id, stars: 5 }, { matchId: id, stars: 6 }],
  ['QuoteQuery', c.QuoteQuery, { hourlyRateCents: '1500', minutes: '240' }, { hourlyRateCents: '0', minutes: '240' }],
  ['QuoteDto', c.QuoteDto, { payCents: 6000, feeCents: 0, totalChargeCents: 6000, feeEnabled: false }, { payCents: -1, feeCents: 0, totalChargeCents: 6000, feeEnabled: false }],
  ['ListPositionsQuery', c.ListPositionsQuery, { restaurantId: id }, {}],
  ['ListPositionsQuery (includeArchived)', c.ListPositionsQuery, { restaurantId: id, includeArchived: 'true' }, { restaurantId: id, includeArchived: 'yes' }],
  ['PositionList', c.PositionList, { items: [{ id, restaurantId: id, code: 'SERVER', name: 'Mesero', archived: false }] }, { items: [{ id, restaurantId: id, code: 'NOT_A_ROLE', name: 'Mesero', archived: false }] }],
  ['PositionDto (archived)', c.PositionDto, { id, restaurantId: id, code: 'SERVER', name: 'Mesero', archived: true }, { id, restaurantId: id, code: 'SERVER', name: 'Mesero', archived: 'yes' }],
  ['UpdatePositionBody', c.UpdatePositionBody, { name: 'Barra' }, {}],
  ['UpdatePositionBody (archive)', c.UpdatePositionBody, { archived: true }, { name: '   ' }],
  ['UpdatePositionBody (unknown field)', c.UpdatePositionBody, { name: 'Barra', archived: false }, { name: 'Barra', code: 'COOK' }],
  ['ListTimeOffQuery', c.ListTimeOffQuery, { restaurantId: id, status: 'PENDING' }, { restaurantId: id, status: 'MAYBE' }],
  ['TimeOffList', c.TimeOffList, { items: [{ id, restaurantId: id, staffId: id, startAt: T0, endAt: T1, reason: null, status: 'PENDING' }] }, { items: [{ id, restaurantId: id, staffId: id, startAt: 'soon', endAt: T1, reason: null, status: 'PENDING' }] }],
  ['ListTimeOffQuery (range)', c.ListTimeOffQuery, { restaurantId: id, status: 'APPROVED', from: T0, to: T1 }, { restaurantId: id, from: 'monday' }],
  ['TeamAvailabilityBody', c.TeamAvailabilityBody, { restaurantId: id, userIds: [id], startAt: T0, endAt: T1 }, { restaurantId: id, userIds: [], startAt: T0, endAt: T1 }],
  ['TeamAvailabilityDto', c.TeamAvailabilityDto, { people: [{ userId: id, shared: true, windows: [{ startAt: T0, endAt: T1 }], busy: [] }] }, { people: [{ userId: id, shared: 'yes', windows: [], busy: [] }] }],
  ['ListSwapsQuery', c.ListSwapsQuery, { restaurantId: id, status: 'APPROVED' }, { restaurantId: id, status: 'DONE' }],
  ['SwapList', c.SwapList, { items: [{ id, shiftId: id, fromStaffId: id, toStaffId: id, status: 'PENDING' }] }, { items: [{ id, shiftId: id, fromStaffId: id, toStaffId: id, status: 'DONE' }] }],
  ['PushSubscriptionBody', c.PushSubscriptionBody, { endpoint: 'https://push.example/abc', keys: { p256dh: 'k', auth: 'a' } }, { endpoint: 'nope', keys: { p256dh: 'k', auth: 'a' } }],
];

describe('schemas accept valid and reject invalid samples', () => {
  it.each(cases)('%s', (_name, schema, good, bad) => {
    expect(schema.safeParse(good).success).toBe(true);
    expect(schema.safeParse(bad).success).toBe(false);
  });
});

describe('parseOut', () => {
  it('strips unknown keys such as addressLine', () => {
    const out = c.parseOut(c.RestaurantPublicDto, {
      id, name: 'X', slug: 'x-1', townCode: 'PONCE', description: null, logoUrl: null, tipPolicy: 'NONE',
      tipNote: null, isListed: true, version: 1, addressLine: 'Calle Luna 1', ownerPhone: '+17875550100',
    });
    expect(out).not.toHaveProperty('addressLine');
    expect(out).not.toHaveProperty('ownerPhone');
  });
  it('throws without echoing values', () => {
    let err: unknown;
    try {
      c.parseOut(c.ContactRevealDto, { workerUserId: id, displayName: 'A', phoneE164: 'SECRET-555', revealedAt: T0 });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(c.ContractOutputError);
    expect(String(err)).toContain('phoneE164');
    expect(String(err)).not.toContain('SECRET-555');
  });
});

describe('events', () => {
  const envelope = (type: string, data: unknown) => ({
    id, type, schemaVersion: 1, occurredAt: T0, tenantId: id, aggregateId: id, aggregateVersion: 1, data,
  });
  it('parses a known event with a valid payload', () => {
    const e = c.parseEvent(envelope('marketplace.offer.created', { offerId: id, postingId: id, restaurantId: id, workerUserId: id, hourlyRateCents: 1500 }));
    expect(e.type).toBe('marketplace.offer.created');
  });
  it('rejects an unknown type and a bad payload', () => {
    expect(() => c.parseEvent(envelope('marketplace.offer.teleported', {}))).toThrow(c.UnknownEventTypeError);
    expect(() => c.parseEvent(envelope('marketplace.rating.created', { matchId: id, stars: 9 }))).toThrow();
    expect(() => c.parseEvent(envelope('constructor.x.y', {}))).toThrow();
  });
  it('covers every event in the catalog', () => {
    expect(c.EVENT_TYPES).toHaveLength(39);
    const phoneEvents = c.EVENT_TYPES.filter((t) =>
      Object.keys((c.EVENT_PAYLOADS[t] as z.ZodObject).shape).some((k) => /phone/i.test(k)),
    );
    expect(phoneEvents).toEqual(['core.user.phone_verified']);
  });
  it('workforce time-off and swap events carry ids, people and times, never a reason (T1604)', () => {
    const timeOff = {
      timeOffId: id,
      restaurantId: id,
      staffId: id,
      userId: id,
      startAt: T0,
      endAt: T1,
      status: 'PENDING',
    };
    expect(c.parseEvent(envelope('workforce.time_off.requested', timeOff)).data).toEqual(timeOff);
    // Stripped, not stored: a reason in a payload never reaches the outbox.
    expect(c.parseEvent(envelope('workforce.time_off.requested', { ...timeOff, reason: 'cita' })).data).not.toHaveProperty('reason');
    expect(() => c.parseEvent(envelope('workforce.time_off.approved', { ...timeOff, status: 'MAYBE' }))).toThrow();
    const swap = {
      swapId: id,
      restaurantId: id,
      shiftId: id,
      fromStaffId: id,
      fromUserId: null,
      toStaffId: id,
      toUserId: id,
      shiftStartAt: T0,
      shiftEndAt: T1,
      status: 'DENIED',
    };
    expect(c.parseEvent(envelope('workforce.swap.rejected', swap)).data).toEqual(swap);
  });
  it('calendar.availability.updated: ownWindows is optional and additive (T1400)', () => {
    const base = { userId: id, sharedWith: [], windows: [{ startAt: T0, endAt: T1 }] };
    expect(c.parseEvent(envelope('calendar.availability.updated', base)).data).toEqual(base);
    const own = { ...base, ownWindows: [{ startAt: T0, endAt: T1 }] };
    expect(c.parseEvent(envelope('calendar.availability.updated', own)).data).toEqual(own);
    expect(() => c.parseEvent(envelope('calendar.availability.updated', { ...base, ownWindows: [{ startAt: T1, endAt: T0 }] }))).toThrow();
    expect(() => c.parseEvent(envelope('calendar.availability.updated', { ...base, ownWindows: 'all' }))).toThrow();
  });
  it('marketplace.profile.updated carries ids and flags only (T1208)', () => {
    const schema = c.EVENT_PAYLOADS['marketplace.profile.updated'];
    expect(Object.keys(schema.shape).sort()).toEqual(['discoverable', 'hasProfile', 'userId']);
    const e = c.parseEvent(envelope('marketplace.profile.updated', { userId: id, hasProfile: true, discoverable: false }));
    expect(e.data).toEqual({ userId: id, hasProfile: true, discoverable: false });
    expect(c.parseEvent(envelope('marketplace.profile.updated', { userId: id, hasProfile: true })).data).toEqual({ userId: id, hasProfile: true });
    // Personal data a careless producer might add is stripped by the parse (enqueue parses before writing).
    const leaky = { userId: id, hasProfile: true, firstName: 'Ana', phoneE164: '+17875550100', photoUrl: 'https://x.example/a.png' };
    expect(c.parseEvent(envelope('marketplace.profile.updated', leaky)).data).toEqual({ userId: id, hasProfile: true });
    expect(() => c.parseEvent(envelope('marketplace.profile.updated', { userId: id, hasProfile: false }))).toThrow();
  });
});

describe('reference data', () => {
  it('has the 78 municipios with unique codes and Spanish labels for positions', () => {
    expect(c.MUNICIPIOS).toHaveLength(78);
    expect(new Set(c.TOWN_CODES).size).toBe(78);
    expect(c.townName('MAYAGUEZ')).toBe('Mayagüez');
    expect(c.POSITION_LABELS.SERVER).toBe('Mesero/a');
    expect(c.TIP_POLICY_LABELS.NONE).toBe('Sin propinas');
  });
});

describe('PositionDto from a workforce deployed before T1000', () => {
  it('reads a response without `archived` as active', () => {
    expect(c.PositionDto.parse({ id, restaurantId: id, code: 'SERVER', name: 'Mesero' }).archived).toBe(false);
  });
});

describe('offer job facts (T1821)', () => {
  const base = { id, postingId: id, restaurantId: id, workerUserId: id, hourlyRateCents: 1500, offerId: id };
  it('a marketplace.offer.created payload from before T1821 still parses, without the job facts', () => {
    const e = c.parseEvent({ id, type: 'marketplace.offer.created', schemaVersion: 1, occurredAt: T0, aggregateId: id, aggregateVersion: 1, data: { ...base, kind: 'OFFER' } });
    const data = e.data as Record<string, unknown>;
    expect(data.restaurantName).toBeUndefined();
    expect(data.positionCode).toBeUndefined();
  });
  it('carries the restaurant name, position and shift window on the offer event', () => {
    const data = c.EVENT_PAYLOADS['marketplace.offer.created'].parse({
      ...base, kind: 'OFFER', restaurantName: 'La Placita', positionCode: 'COOK', startAt: T0, endAt: T1,
    });
    expect(data).toMatchObject({ restaurantName: 'La Placita', positionCode: 'COOK', startAt: T0, endAt: T1 });
  });
  it('rejects a position code outside the enum on the offer event', () => {
    expect(c.EVENT_PAYLOADS['marketplace.offer.created'].safeParse({ ...base, positionCode: 'CHEF' }).success).toBe(false);
  });
  it('reads an OfferDto from a Marketplace that predates the job facts as no job', () => {
    const offer = { id, postingId: id, kind: 'OFFER', restaurantId: id, workerUserId: id, status: 'OFFERED', hourlyRateCents: 1500, tipPolicy: 'POOLED', message: null, expiresAt: T1 };
    expect(c.OfferDto.parse(offer).job).toBeNull();
  });
  it('carries the job (restaurant name and slug, position, window) when Marketplace sends it', () => {
    const offer = { id, postingId: id, kind: 'OFFER', restaurantId: id, workerUserId: id, status: 'OFFERED', hourlyRateCents: 1500, tipPolicy: 'POOLED', message: null, expiresAt: T1 };
    const job = { restaurantName: 'La Placita', restaurantSlug: 'la-placita', positionCode: 'COOK', startAt: T0, endAt: T1 };
    expect(c.parseOut(c.OfferDto, { ...offer, job }).job).toEqual(job);
  });
});

describe('OfferDto match (T1301)', () => {
  const offer = { id, postingId: id, kind: 'APPLICATION', restaurantId: id, workerUserId: id, status: 'ACCEPTED_BY_RESTAURANT', hourlyRateCents: 1500, tipPolicy: 'POOLED', message: null, expiresAt: T1 };
  it('carries the failed match and its reason code', () => {
    const out = c.parseOut(c.OfferDto, { ...offer, match: { status: 'FAILED', failureReason: 'WORKER_BUSY' } });
    expect(out.match).toEqual({ status: 'FAILED', failureReason: 'WORKER_BUSY' });
  });
  it('reads a response from a Marketplace deployed before T1301 as no match', () => {
    expect(c.OfferDto.parse(offer).match).toBeNull();
  });
  it('rejects a match status outside the enum', () => {
    expect(c.OfferDto.safeParse({ ...offer, match: { status: 'LOST', failureReason: null } }).success).toBe(false);
  });
});

describe('RankedPostingDto mismatches (T1306)', () => {
  const posting = { id, restaurant, positionCode: 'BARTENDER', startAt: T0, endAt: T1, hourlyRateCents: 1500, estimatedPayCents: 6000, tipPolicy: 'POOLED', tipNote: null, note: null, status: 'OPEN', score: 0.5, reasons: ['matching.reason.available'] };
  it('carries the preference misses as dictionary keys', () => {
    const out = c.parseOut(c.RankedPostingDto, { ...posting, mismatches: ['matching.mismatch.rate', 'matching.mismatch.town'] });
    expect(out.mismatches).toEqual(['matching.mismatch.rate', 'matching.mismatch.town']);
  });
  it('reads a response from a Marketplace deployed before T1306 as no mismatches', () => {
    expect(c.RankedPostingDto.parse(posting).mismatches).toEqual([]);
  });
});
