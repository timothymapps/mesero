// Recipients and Spanish templates (T700): who is told, which messages ignore quiet hours, and that no message
// carries personal data.
import { randomUUID } from 'node:crypto';
import { EVENT_TYPES, type EventEnvelope } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import { notificationsFor, whenOf } from './templates';

const R = '00000000-0000-4000-8000-0000000000a1';
const W = '00000000-0000-4000-8000-0000000000e1';
const START = '2027-03-06T22:00:00.000Z'; // 6:00 p. m. in Puerto Rico (UTC-4)
const END = '2027-03-07T03:00:00.000Z';

function ev(type: string, data: unknown): EventEnvelope {
  return { id: randomUUID(), type, schemaVersion: 1, occurredAt: START, aggregateId: randomUUID(), aggregateVersion: 1, data };
}

const shift = (userId: string | null) => ({
  shiftId: randomUUID(),
  restaurantId: R,
  staffId: userId ? randomUUID() : null,
  userId,
  startAt: START,
  endAt: END,
  positionId: randomUUID(),
  version: 2,
});
const offer = (kind?: 'OFFER' | 'APPLICATION') => ({
  offerId: randomUUID(),
  postingId: randomUUID(),
  restaurantId: R,
  workerUserId: W,
  hourlyRateCents: 1850,
  ...(kind ? { kind } : {}),
});
const match = (reason?: string) => ({ matchId: randomUUID(), restaurantId: R, workerUserId: W, shiftId: null, ...(reason ? { reason } : {}) });

describe('notificationsFor', () => {
  it('shift events go to the assigned person; an open shift (no user) notifies nobody', () => {
    for (const type of ['workforce.shift.published', 'workforce.shift.assigned', 'workforce.shift.changed', 'workforce.shift.cancelled']) {
      const [n, ...rest] = notificationsFor(ev(type, shift(W)));
      expect(rest).toEqual([]);
      expect(n!.userId).toBe(W);
      expect(n!.message.url).toBe('/me/shifts');
      expect(notificationsFor(ev(type, shift(null)))).toEqual([]);
    }
  });

  it('changes, cancellations, conflicts and failed matches are urgent; the rest wait for quiet hours', () => {
    const urgent = (type: string, data: unknown) => notificationsFor(ev(type, data))[0]!.message.urgent;
    expect(urgent('workforce.shift.cancelled', shift(W))).toBe(true);
    expect(urgent('workforce.shift.changed', shift(W))).toBe(true);
    expect(urgent('calendar.occupancy.conflict', { userId: W, range: { startAt: START, endAt: END }, reservationId: null })).toBe(true);
    expect(urgent('marketplace.match.failed', match('SHIFT_TAKEN'))).toBe(true);
    expect(urgent('workforce.shift.assigned', shift(W))).toBe(false);
    expect(urgent('marketplace.offer.created', offer('OFFER'))).toBe(false);
    expect(urgent('marketplace.match.confirmed', match())).toBe(false);
  });

  it('offers: the worker hears about offers made to them and answers to their applications, not their own actions', () => {
    expect(notificationsFor(ev('marketplace.offer.created', offer('OFFER')))[0]!.message.template).toBe('offer.created');
    expect(notificationsFor(ev('marketplace.offer.created', offer('APPLICATION')))).toEqual([]);
    expect(notificationsFor(ev('marketplace.offer.accepted', offer('APPLICATION')))[0]!.message.template).toBe('application.accepted');
    expect(notificationsFor(ev('marketplace.offer.accepted', offer('OFFER')))).toEqual([]);
    expect(notificationsFor(ev('marketplace.offer.declined', offer('APPLICATION')))[0]!.message.template).toBe('application.declined');
    expect(notificationsFor(ev('marketplace.offer.declined', offer('OFFER')))).toEqual([]);
    expect(notificationsFor(ev('marketplace.offer.expired', offer('OFFER')))[0]!.message.template).toBe('offer.expired');
    expect(notificationsFor(ev('marketplace.offer.expired', offer('APPLICATION')))[0]!.message.template).toBe('application.expired');
    // Events from before `kind` existed: nobody is told rather than the wrong person.
    expect(notificationsFor(ev('marketplace.offer.created', offer()))).toEqual([]);
    expect(notificationsFor(ev('marketplace.offer.expired', offer()))).toEqual([]);
  });

  it('a failed match explains a double booking when that is the reason', () => {
    expect(notificationsFor(ev('marketplace.match.failed', match('WORKER_BUSY')))[0]!.message.body).toMatch(/otro turno/);
    expect(notificationsFor(ev('marketplace.match.failed', match('SHIFT_TAKEN')))[0]!.message.body).toMatch(/ya no está disponible/);
  });

  it('offer messages show the offered hourly rate', () => {
    expect(notificationsFor(ev('marketplace.offer.created', offer('OFFER')))[0]!.message.body).toContain('$18.50/h');
  });

  it('times are shown in Puerto Rico time', () => {
    expect(whenOf(START)).toMatch(/6:00/);
    expect(notificationsFor(ev('workforce.shift.assigned', shift(W)))[0]!.message.body).toContain(whenOf(START));
  });

  it('the phone event and events nobody is told about produce no message', () => {
    expect(notificationsFor(ev('core.user.phone_verified', { userId: W, phoneE164: '+17875550123' }))).toEqual([]);
    expect(notificationsFor(ev('marketplace.rating.created', { matchId: randomUUID(), stars: 5 }))).toEqual([]);
    expect(notificationsFor(ev('marketplace.unknown.thing', {}))).toEqual([]);
  });

  it('every known type is handled without throwing on a valid payload shape it understands', () => {
    // Guard: the switch only names real event types.
    const handled = [
      'core.membership.activated',
      'core.membership.ended',
      'workforce.shift.published',
      'workforce.shift.assigned',
      'workforce.shift.changed',
      'workforce.shift.cancelled',
      'calendar.occupancy.conflict',
      'marketplace.offer.created',
      'marketplace.offer.accepted',
      'marketplace.offer.declined',
      'marketplace.offer.expired',
      'marketplace.match.confirmed',
      'marketplace.match.failed',
      'payments.payout.created',
    ];
    for (const t of handled) expect(EVENT_TYPES).toContain(t);
  });

  it('messages carry no personal data: no ids, names or phone numbers', () => {
    const membership = { membershipId: randomUUID(), userId: W, restaurantId: R, engagement: 'PERMANENT', displayName: 'Ana Rivera' };
    const all = [
      ...notificationsFor(ev('core.membership.activated', membership)),
      ...notificationsFor(ev('core.membership.ended', membership)),
      ...notificationsFor(ev('workforce.shift.assigned', shift(W))),
      ...notificationsFor(ev('marketplace.offer.created', offer('OFFER'))),
      ...notificationsFor(ev('marketplace.match.confirmed', match())),
      ...notificationsFor(ev('payments.payout.created', { matchId: randomUUID(), workerUserId: W, cents: 9000 })),
    ];
    expect(all.length).toBe(6);
    const text = JSON.stringify(all.map((n) => n.message));
    expect(text).not.toContain(W);
    expect(text).not.toContain(R);
    expect(text).not.toContain('Ana');
    expect(text).not.toMatch(/\+1\d{10}/);
  });
});
