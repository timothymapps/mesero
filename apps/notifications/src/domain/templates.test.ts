// Recipients and Spanish templates (T700): who is told, which messages ignore quiet hours, and that no message
// carries personal data.
import { randomUUID } from 'node:crypto';
import { EVENT_TYPES, type EventEnvelope } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import { notificationsFor, reminderPlan, whenOf } from './templates';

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

  it('an unassigned shift tells the person removed (previousUserId), not the open shift (T1504)', () => {
    const [n, ...rest] = notificationsFor(ev('workforce.shift.changed', { ...shift(null), previousUserId: W }));
    expect(rest).toEqual([]);
    expect(n!.userId).toBe(W);
    expect(n!.message.template).toBe('shift.unassigned');
    expect(n!.message.title).toBe('Ya no estás asignado a un turno');
    expect(n!.message.body).toContain(whenOf(START));
    expect(n!.message.urgent).toBe(true);
  });

  it('a draft reaches nobody: no assignment, change or cancellation notice, and no reminder (T1504)', () => {
    const draft = { ...shift(W), status: 'DRAFT' };
    expect(notificationsFor(ev('workforce.shift.assigned', draft))).toEqual([]);
    expect(notificationsFor(ev('workforce.shift.changed', draft))).toEqual([]);
    expect(notificationsFor(ev('workforce.shift.changed', { ...shift(null), status: 'DRAFT', previousUserId: W }))).toEqual([]);
    expect(notificationsFor(ev('workforce.shift.cancelled', { ...draft, status: 'CANCELLED', previousStatus: 'DRAFT' }))).toEqual([]);
    expect(reminderPlan(ev('workforce.shift.assigned', draft), new Date(START))).toEqual({ shiftId: draft.shiftId });
  });

  describe('a reverted reassign (T1607)', () => {
    const HOLDER = '00000000-0000-4000-8000-0000000000e9';

    it('tells the person who briefly held the shift (shift.reverted, urgent); the restored holder hears nothing', () => {
      const out = notificationsFor(ev('workforce.shift.changed', { ...shift(HOLDER), status: 'ASSIGNED', previousUserId: W, reverted: true }));
      expect(out).toHaveLength(1);
      expect(out[0]!.userId).toBe(W);
      expect(out[0]!.message).toMatchObject({ template: 'shift.reverted', urgent: true, url: '/me/shifts' });
      expect(out[0]!.message.body).toBe(`Ya no tienes el turno del ${whenOf(START)}: no se pudo completar el cambio.`);
      // A reverted assign of an open shift: nobody holds it now, the person assigned for a moment is told.
      expect(
        notificationsFor(ev('workforce.shift.changed', { ...shift(null), status: 'PUBLISHED', previousUserId: W, reverted: true })).map(
          (n) => `${n.userId}:${n.message.template}`,
        ),
      ).toEqual([`${W}:shift.reverted`]);
    });

    it('a reverted time change (same person) tells them the original time stands', () => {
      const out = notificationsFor(ev('workforce.shift.changed', { ...shift(W), status: 'ASSIGNED', previousUserId: W, reverted: true }));
      expect(out).toHaveLength(1);
      expect(out[0]!.userId).toBe(W);
      expect(out[0]!.message).toMatchObject({ template: 'shift.change_reverted', title: 'Tu turno no cambió', urgent: true, url: '/me/shifts' });
      expect(out[0]!.message.body).toBe(`No se pudo completar el cambio. Tu turno sigue el ${whenOf(START)}.`);
    });

    it('a reverted draft, or a revert with no one in between, tells nobody', () => {
      expect(notificationsFor(ev('workforce.shift.changed', { ...shift(HOLDER), status: 'DRAFT', previousUserId: W, reverted: true }))).toEqual([]);
      expect(notificationsFor(ev('workforce.shift.changed', { ...shift(W), status: 'ASSIGNED', reverted: true }))).toEqual([]);
    });

    it('an event without `reverted` (older events) behaves as before', () => {
      expect(notificationsFor(ev('workforce.shift.changed', shift(W))).map((n) => n.message.template)).toEqual(['shift.changed']);
      expect(
        notificationsFor(ev('workforce.shift.changed', { ...shift(HOLDER), previousUserId: W })).map((n) => `${n.userId}:${n.message.template}`),
      ).toEqual([`${HOLDER}:shift.changed`]);
    });
  });

  it('publishing a staffed draft tells the person once; cancelling a published shift still tells them', () => {
    const published = { ...shift(W), status: 'ASSIGNED' };
    const [n, ...rest] = notificationsFor(ev('workforce.shift.published', published));
    expect(rest).toEqual([]);
    expect(n!.userId).toBe(W);
    expect(n!.message.template).toBe('shift.assigned');
    expect(notificationsFor(ev('workforce.shift.cancelled', { ...published, status: 'CANCELLED', previousStatus: 'ASSIGNED' }))).toHaveLength(1);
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

  it('a draft conflict tells the person clearly and the owners without naming anyone (T1606)', () => {
    const O = randomUUID();
    // The clashing person (W) is also in the owner list here: they are told once, as the person.
    const conflict = { userId: W, range: { startAt: START, endAt: END }, reservationId: null, shiftId: randomUUID(), restaurantId: R, status: 'DRAFT' };
    const out = notificationsFor(ev('calendar.occupancy.conflict', conflict), [O, W]);
    expect(out.map((n) => n.userId)).toEqual([W, O]);
    const [person, owner] = out;
    expect(person!.message.template).toBe('occupancy.conflict_draft');
    expect(person!.message.body).toBe(
      `Hay un turno pendiente de publicar el ${whenOf(START)} en tu restaurante que choca con otro compromiso tuyo. El restaurante lo revisará.`,
    );
    expect(person!.message.urgent).toBe(true);
    expect(owner!.message.template).toBe('occupancy.conflict_draft_owner');
    expect(owner!.message.body).toBe(`El turno pendiente del ${whenOf(START)} choca con otro compromiso de un miembro del equipo.`);
    expect(owner!.message.url).toBe(`/schedule/${R}`);
  });

  it('a draft conflict never names the other commitment, restaurant or people', () => {
    const other = randomUUID();
    const conflict = { userId: W, range: { startAt: START, endAt: END }, reservationId: other, shiftId: randomUUID(), restaurantId: R, status: 'DRAFT' };
    const out = notificationsFor(ev('calendar.occupancy.conflict', conflict), [randomUUID()]);
    // The person's message names neither the other commitment nor any id; the owner link carries only their own restaurant.
    const text = JSON.stringify(out[0]!.message);
    expect(text).not.toContain(other);
    expect(text).not.toContain(R);
    expect(text).not.toContain(W);
    expect(JSON.stringify(out[1]!.message)).not.toContain(other);
  });

  it('published and older conflicts keep the generic message; owners are not told', () => {
    const published = { userId: W, range: { startAt: START, endAt: END }, reservationId: null, shiftId: randomUUID(), restaurantId: R, status: 'ASSIGNED' };
    const old = { userId: W, range: { startAt: START, endAt: END }, reservationId: null };
    for (const data of [published, old]) {
      const out = notificationsFor(ev('calendar.occupancy.conflict', data), [randomUUID()]);
      expect(out).toHaveLength(1);
      expect(out[0]!.userId).toBe(W);
      expect(out[0]!.message.template).toBe('occupancy.conflict');
      expect(out[0]!.message.body).toBe(`Tienes dos compromisos a la vez el ${whenOf(START)}. Revisa tu calendario.`);
    }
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

describe('payments.charge.failed (T1106)', () => {
  const PAID_SHIFT_END = '2026-12-05T03:00:00.000Z'; // Friday 4 Dec, 11:00 p. m. in Puerto Rico
  const O1 = '00000000-0000-4000-8000-0000000000f1';
  const O2 = '00000000-0000-4000-8000-0000000000f2';
  const failed = (over: Record<string, unknown> = {}) =>
    ev('payments.charge.failed', { matchId: randomUUID(), restaurantId: R, cents: 1600, autoPaid: true, shiftEndAt: PAID_SHIFT_END, ...over });

  it('an automatic charge says so, with the amount, the shift day and where to fix the card', () => {
    const [n] = notificationsFor(failed(), [O1]);
    expect(n!.userId).toBe(O1);
    expect(n!.message).toEqual({
      template: 'payment.auto_charge_failed',
      title: 'No cobramos el pago automático',
      body: 'No pudimos cobrar el pago automático de $16.00 (turno del viernes, 4 de diciembre). Revisa tu tarjeta en Pagos.',
      url: `/payments/${R}`,
      urgent: true,
    });
  });

  it('a charge that was not automatic uses the plain wording', () => {
    const [n] = notificationsFor(failed({ autoPaid: false }), [O1]);
    expect(n!.message.template).toBe('payment.charge_failed');
    expect(n!.message.body).toBe('No pudimos cobrar $16.00 (turno del viernes, 4 de diciembre). Revisa tu tarjeta en Pagos.');
  });

  it('an older event without autoPaid or shiftEndAt still reads (plain wording, no shift day)', () => {
    const [n] = notificationsFor(ev('payments.charge.failed', { matchId: randomUUID(), restaurantId: R, cents: 900 }), [O1]);
    expect(n!.message.body).toBe('No pudimos cobrar $9.00. Revisa tu tarjeta en Pagos.');
  });

  it('goes to every owner given and to nobody else; no owners means no message', () => {
    expect(notificationsFor(failed(), [O1, O2]).map((n) => n.userId)).toEqual([O1, O2]);
    expect(notificationsFor(failed(), [])).toEqual([]);
    expect(notificationsFor(failed())).toEqual([]);
  });

  it('the message names no worker, phone or card', () => {
    // Title and body only: the link carries the restaurant id, which has digits of its own.
    const text = notificationsFor(failed({ autoPaid: true }), [O1])
      .map((n) => `${n.message.title} ${n.message.body}`)
      .join(' ');
    expect(text).not.toContain(W);
    expect(text).not.toMatch(/\+\d/);
    expect(text).not.toMatch(/\d{4}/); // no card digits, no phone digits
    expect(text).not.toMatch(/\bcard\b|\bvisa\b|mastercard|\bpm_/i); // "tarjeta" is the word we use for the card in the copy
  });
});

describe('time off and swap requests (T1604)', () => {
  const OWNER_A = '00000000-0000-4000-8000-0000000000f1';
  const OWNER_B = '00000000-0000-4000-8000-0000000000f2';
  const COLLEAGUE = '00000000-0000-4000-8000-0000000000e2';
  const timeOff = (status: string) => ({
    timeOffId: randomUUID(),
    restaurantId: R,
    staffId: randomUUID(),
    userId: W,
    startAt: START,
    endAt: END,
    status,
  });
  const swap = (status: string) => ({
    swapId: randomUUID(),
    restaurantId: R,
    shiftId: randomUUID(),
    fromStaffId: randomUUID(),
    fromUserId: W,
    toStaffId: randomUUID(),
    toUserId: COLLEAGUE,
    shiftStartAt: START,
    shiftEndAt: END,
    status,
  });

  it('a new time-off request tells every owner except the requester, with a link to the requests page', () => {
    const out = notificationsFor(ev('workforce.time_off.requested', timeOff('PENDING')), [OWNER_A, W, OWNER_B]);
    expect(out.map((n) => n.userId)).toEqual([OWNER_A, OWNER_B]);
    expect(out[0]?.message).toMatchObject({ template: 'time_off.requested', url: `/schedule/${R}/requests`, urgent: false });
    expect(out[0]?.message.body).toContain('Pidieron tiempo libre');
  });

  it('the decision on time off goes to the requester only', () => {
    expect(notificationsFor(ev('workforce.time_off.approved', timeOff('APPROVED')), [OWNER_A]).map((n) => n.userId)).toEqual([W]);
    const rejected = notificationsFor(ev('workforce.time_off.rejected', timeOff('DENIED')), [OWNER_A]);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({ userId: W, message: { template: 'time_off.rejected', url: '/me/time-off' } });
  });

  it('a withdrawn time-off request tells nobody', () => {
    expect(notificationsFor(ev('workforce.time_off.cancelled', timeOff('CANCELLED')), [OWNER_A])).toEqual([]);
  });

  it('a new swap request tells the owners and the colleague offered the shift, not the requester', () => {
    const out = notificationsFor(ev('workforce.swap.requested', swap('PENDING')), [OWNER_A, W]);
    expect(out.map((n) => `${n.userId}:${n.message.template}`).sort()).toEqual(
      [`${OWNER_A}:swap.requested`, `${COLLEAGUE}:swap.offered`].sort(),
    );
    expect(out.find((n) => n.userId === COLLEAGUE)?.message.body).toContain('El restaurante decide.');
  });

  it('swap decisions: approved and rejected go to the requester; a cancelled offer goes to the colleague', () => {
    expect(notificationsFor(ev('workforce.swap.approved', swap('APPROVED')), [OWNER_A]).map((n) => n.userId)).toEqual([W]);
    expect(notificationsFor(ev('workforce.swap.rejected', swap('DENIED')), [OWNER_A]).map((n) => n.message.template)).toEqual([
      'swap.rejected',
    ]);
    expect(notificationsFor(ev('workforce.swap.cancelled', swap('CANCELLED')), [OWNER_A])).toEqual([
      expect.objectContaining({ userId: COLLEAGUE, message: expect.objectContaining({ template: 'swap.cancelled' }) }),
    ]);
  });

  it('the messages name no reason, phone or person', () => {
    const all = [
      ...notificationsFor(ev('workforce.time_off.requested', { ...timeOff('PENDING'), reason: 'cita medica' }), [OWNER_A]),
      ...notificationsFor(ev('workforce.time_off.approved', timeOff('APPROVED')), []),
      ...notificationsFor(ev('workforce.swap.requested', swap('PENDING')), [OWNER_A]),
    ];
    expect(all.length).toBeGreaterThan(0);
    const text = JSON.stringify(all.map((n) => n.message));
    expect(text).not.toContain('cita medica');
    expect(text).not.toContain(W);
    expect(text).not.toMatch(/\+1\d{10}/);
  });
});

// T1821: an offer names the restaurant, the position and the shift's day and time, so the worker can decide without
// opening the app. Old events (no job facts) keep the generic text.
describe('offer text names the job (T1821)', () => {
  const SAT_START = '2026-12-12T22:00:00.000Z'; // sáb 12 dic, 6:00 p. m. in Puerto Rico
  const SAT_END = '2026-12-13T02:00:00.000Z'; // 10:00 p. m.
  const job = { restaurantName: 'La Placita', positionCode: 'COOK', startAt: SAT_START, endAt: SAT_END };
  const offerBody = (extra: Record<string, unknown>) => notificationsFor(ev('marketplace.offer.created', { ...offer('OFFER'), ...extra }))[0]!.message;

  it('names the restaurant, position, day, time window and pay', () => {
    const m = offerBody(job);
    expect(m.body).toBe('La Placita te ofrece un turno de Cocinero/a el sáb 12 dic, 6–10 p. m., a $18.50/h. Responde antes de que venza.');
    expect(m.template).toBe('offer.created');
    expect(m.url).toBe('/applications');
  });

  it('a window that crosses noon keeps both periods', () => {
    const m = offerBody({ ...job, startAt: '2026-12-12T15:00:00.000Z', endAt: '2026-12-12T19:00:00.000Z' }); // 11 a. m. to 3 p. m.
    expect(m.body).toContain('el sáb 12 dic, 11 a. m.–3 p. m., a $18.50/h.');
  });

  it('a half hour keeps its minutes', () => {
    const m = offerBody({ ...job, startAt: '2026-12-12T22:30:00.000Z', endAt: '2026-12-13T02:00:00.000Z' });
    expect(m.body).toContain('6:30–10 p. m.');
  });

  it('falls back to the generic text when any job fact is missing (old events)', () => {
    expect(offerBody({}).body).toBe('Un restaurante te ofrece un turno a $18.50/h. Responde antes de que venza.');
    expect(offerBody({ restaurantName: 'La Placita' }).body).toBe('Un restaurante te ofrece un turno a $18.50/h. Responde antes de que venza.');
    expect(offerBody({ ...job, positionCode: undefined }).body).toBe('Un restaurante te ofrece un turno a $18.50/h. Responde antes de que venza.');
  });

  it('stays short and carries no address or phone', () => {
    const m = offerBody(job);
    expect(m.body.length).toBeLessThan(160);
    expect(m.body).not.toMatch(/\+?\d{10}|calle|dirección/i);
  });

  it('an application still produces no notification, with or without job facts', () => {
    expect(notificationsFor(ev('marketplace.offer.created', { ...offer('APPLICATION'), ...job }))).toEqual([]);
  });
});
