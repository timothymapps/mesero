// Who is told about an event, and what they are told (T700). Pure: no I/O.
//
// Recipients are the people named in the payload, except the restaurant-side ones: `payments.charge.failed` and
// `workforce.time_off.requested` / `workforce.swap.requested` go to the restaurant's owners and managers (T1605; the
// `restaurant_owner` read model, passed in by the caller; the requester is left out). A DRAFT
// `calendar.occupancy.conflict` (T1606) goes to them too. Other restaurant-side events (an owner told that a worker applied or accepted) still have no
// recipient (MIGRATION_STATE follow-up). `marketplace.posting.*` ("matching workers") also waits: choosing workers is
// Marketplace's recommendation job, not something to recompute.
//
// Messages carry no personal data: no names, no phone numbers, no card details. Money messages show the amount
// of the charge, nothing more. Every message links to the page where the person can act.
import { EVENT_PAYLOADS, POSITION_LABELS, type EventEnvelope, type EventType } from '@mesero/contracts';

export interface Message {
  /** Stable template id, stored on the delivery (e.g. `shift.cancelled`). */
  template: string;
  title: string;
  body: string;
  /** Path in the web app, relative (the channel decides the origin). */
  url: string;
  /** Urgent messages ignore quiet hours. */
  urgent: boolean;
}

export interface Notification {
  userId: string;
  message: Message;
}

const AT = new Intl.DateTimeFormat('es-PR', {
  timeZone: 'America/Puerto_Rico',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

/** "sáb, 6 mar, 6:00 p. m." in Puerto Rico time. */
export function whenOf(iso: string): string {
  return AT.format(new Date(iso));
}

function rate(cents: number): string {
  return `$${(cents / 100).toFixed(2)}/h`;
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const DAY_SHORT = new Intl.DateTimeFormat('es-PR', { timeZone: 'America/Puerto_Rico', weekday: 'short', day: 'numeric', month: 'short' });
const CLOCK = new Intl.DateTimeFormat('es-PR', { timeZone: 'America/Puerto_Rico', hour: 'numeric', minute: '2-digit' });

/** ICU puts no-break spaces in "p. m."; the SMS wants plain ones. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

/** "6", "6:30" and "p. m." for one instant in Puerto Rico time. */
function clockOf(iso: string): { time: string; period: string } {
  const parts = CLOCK.formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const minute = part('minute');
  return { time: minute === '00' ? part('hour') : `${part('hour')}:${minute}`, period: plain(part('dayPeriod')) };
}

/** "6–10 p. m." or "11 a. m.–3 p. m." in Puerto Rico time; the period is only repeated when it changes. */
function windowOf(startAt: string, endAt: string): string {
  const from = clockOf(startAt);
  const to = clockOf(endAt);
  return from.period === to.period ? `${from.time}–${to.time} ${to.period}` : `${from.time} ${from.period}–${to.time} ${to.period}`;
}

/**
 * The offer text (T1821). With the job facts: "La Placita te ofrece un turno de Cocinero/a el sáb 12 dic, 6–10 p. m.,
 * a $18.00/h. Responde antes de que venza." Without them (events from before T1821): the generic text.
 */
function offerBody(o: Payload<'marketplace.offer.created'>): string {
  const pay = rate(o.hourlyRateCents);
  if (!o.restaurantName || !o.positionCode || !o.startAt || !o.endAt) {
    return `Un restaurante te ofrece un turno a ${pay}. Responde antes de que venza.`;
  }
  const day = plain(DAY_SHORT.format(new Date(o.startAt))).replace(',', '');
  return `${o.restaurantName} te ofrece un turno de ${POSITION_LABELS[o.positionCode]} el ${day}, ${windowOf(o.startAt, o.endAt)}, a ${pay}. Responde antes de que venza.`;
}

/** "viernes, 4 de diciembre" in Puerto Rico time: the day of the shift a charge was for. */
const SHIFT_DAY = new Intl.DateTimeFormat('es-PR', {
  timeZone: 'America/Puerto_Rico',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

type Payload<T extends EventType> = ReturnType<(typeof EVENT_PAYLOADS)[T]['parse']>;

function parse<T extends EventType>(type: T, data: unknown): Payload<T> {
  return EVENT_PAYLOADS[type].parse(data) as Payload<T>;
}

function one(userId: string | null | undefined, message: Message): Notification[] {
  return userId ? [{ userId, message }] : [];
}

/**
 * A failed restaurant charge (T1105, T1106). Names no worker, phone or card: the amount, the day of the shift when
 * known, and where to fix the card. Automatic charges say so, because the owner never confirmed those hours.
 */
export function chargeFailedMessage(c: Payload<'payments.charge.failed'>): Message {
  const amount = money(c.cents);
  const shift = c.shiftEndAt ? ` (turno del ${SHIFT_DAY.format(new Date(c.shiftEndAt))})` : '';
  const url = `/payments/${c.restaurantId}`;
  if (c.autoPaid) {
    return {
      template: 'payment.auto_charge_failed',
      title: 'No cobramos el pago automático',
      body: `No pudimos cobrar el pago automático de ${amount}${shift}. Revisa tu tarjeta en Pagos.`,
      url,
      urgent: true,
    };
  }
  return {
    template: 'payment.charge_failed',
    title: 'No pudimos cobrar un pago',
    body: `No pudimos cobrar ${amount}${shift}. Revisa tu tarjeta en Pagos.`,
    url,
    urgent: true,
  };
}

/**
 * The notifications an event produces; empty for types Notifications does not tell anyone about.
 * `ownerIds` are the restaurant's active owners (and, for staff requests, its managers; T1605).
 */
export function notificationsFor(event: EventEnvelope, ownerIds: readonly string[] = []): Notification[] {
  switch (event.type) {
    case 'core.membership.activated': {
      const m = parse(event.type, event.data);
      return one(m.userId, {
        template: 'membership.activated',
        title: 'Ya eres parte del equipo',
        body: 'Tu solicitud fue aprobada. Ya puedes ver tus turnos.',
        url: '/me/shifts',
        urgent: false,
      });
    }
    case 'core.membership.ended': {
      const m = parse(event.type, event.data);
      return one(m.userId, {
        template: 'membership.ended',
        title: 'Ya no formas parte de un equipo',
        body: 'Un restaurante terminó tu membresía. Tus turnos futuros allí se cancelaron.',
        url: '/me/shifts',
        urgent: false,
      });
    }
    case 'workforce.shift.published':
    case 'workforce.shift.assigned': {
      const s = parse(event.type, event.data);
      if (s.status === 'DRAFT') return []; // Drafts reach staff at "Publicar semana" only (T1504).
      return one(s.userId, {
        template: 'shift.assigned',
        title: 'Tienes un turno nuevo',
        body: `Turno: ${whenOf(s.startAt)}.`,
        url: '/me/shifts',
        urgent: false,
      });
    }
    case 'workforce.shift.changed': {
      const s = parse(event.type, event.data);
      if (s.status === 'DRAFT') return []; // Still a draft: nothing reaches staff before it is published (T1504).
      if (s.reverted) {
        // T1607: a saga rolled back (Calendar commit failed). The shift is back as it was, so its holder hears
        // nothing; only the person who briefly held it (and may have been told "Tienes un turno nuevo") is told.
        // Same person before and after (a time change rolled back): they were told 'Tu turno cambió' with the new
        // time, so tell them the original time stands.
        if (s.userId && s.previousUserId === s.userId) {
          return one(s.userId, {
            template: 'shift.change_reverted',
            title: 'Tu turno no cambió',
            body: `No se pudo completar el cambio. Tu turno sigue el ${whenOf(s.startAt)}.`,
            url: '/me/shifts',
            urgent: true,
          });
        }
        if (!s.previousUserId || s.previousUserId === s.userId) return [];
        return one(s.previousUserId, {
          template: 'shift.reverted',
          title: 'No se completó el cambio de turno',
          body: `Ya no tienes el turno del ${whenOf(s.startAt)}: no se pudo completar el cambio.`,
          url: '/me/shifts',
          urgent: true,
        });
      }
      if (s.userId) {
        return one(s.userId, {
          template: 'shift.changed',
          title: 'Tu turno cambió',
          body: `Nuevo horario: ${whenOf(s.startAt)}.`,
          url: '/me/shifts',
          urgent: true,
        });
      }
      // Unassigned (T1504): the event's userId is empty, so the person removed is named as previousUserId.
      return one(s.previousUserId, {
        template: 'shift.unassigned',
        title: 'Ya no estás asignado a un turno',
        body: `Ya no estás asignado al turno del ${whenOf(s.startAt)}.`,
        url: '/me/shifts',
        urgent: true,
      });
    }
    case 'workforce.shift.cancelled': {
      const s = parse(event.type, event.data);
      if (s.previousStatus === 'DRAFT') return []; // A cancelled draft was never announced (T1504).
      return one(s.userId, {
        template: 'shift.cancelled',
        title: 'Turno cancelado',
        body: `Se canceló tu turno del ${whenOf(s.startAt)}.`,
        url: '/me/shifts',
        urgent: true,
      });
    }
    case 'calendar.occupancy.conflict': {
      const o = parse(event.type, event.data);
      if (o.status === 'DRAFT') {
        // T1606: a draft is not shown to its person (T1504), so say what it is and that the restaurant will review it.
        // No restaurant name (Notifications keeps none) and nothing about the other commitment.
        const person = one(o.userId, {
          template: 'occupancy.conflict_draft',
          title: 'Turno pendiente con un choque',
          body: `Hay un turno pendiente de publicar el ${whenOf(o.range.startAt)} en tu restaurante que choca con otro compromiso tuyo. El restaurante lo revisará.`,
          url: '/me/calendar',
          urgent: true,
        });
        // The owners are told without naming anyone; the clashing person is left out of the owner list.
        const owners = o.restaurantId
          ? ownerMessages(ownerIds, o.userId, {
              template: 'occupancy.conflict_draft_owner',
              title: 'Choque con un turno pendiente',
              body: `El turno pendiente del ${whenOf(o.range.startAt)} choca con otro compromiso de un miembro del equipo.`,
              url: `/schedule/${o.restaurantId}`,
              urgent: false,
            })
          : [];
        return [...person, ...owners];
      }
      return one(o.userId, {
        template: 'occupancy.conflict',
        title: 'Conflicto de horario',
        body: `Tienes dos compromisos a la vez el ${whenOf(o.range.startAt)}. Revisa tu calendario.`,
        url: '/me/calendar',
        urgent: true,
      });
    }
    case 'marketplace.offer.created': {
      const o = parse(event.type, event.data);
      if (o.kind !== 'OFFER') return []; // An application is news for the restaurant (deferred).
      return one(o.workerUserId, {
        template: 'offer.created',
        title: 'Te ofrecieron un turno',
        body: offerBody(o),
        url: '/applications',
        urgent: false,
      });
    }
    case 'marketplace.offer.accepted': {
      const o = parse(event.type, event.data);
      if (o.kind !== 'APPLICATION') return []; // The worker accepted an offer: news for the restaurant (deferred).
      return one(o.workerUserId, {
        template: 'application.accepted',
        title: 'Aceptaron tu solicitud',
        body: 'Estamos confirmando el turno. Te avisaremos en cuanto quede reservado.',
        url: '/applications',
        urgent: false,
      });
    }
    case 'marketplace.offer.declined': {
      const o = parse(event.type, event.data);
      if (o.kind !== 'APPLICATION') return [];
      return one(o.workerUserId, {
        template: 'application.declined',
        title: 'Tu solicitud no fue aceptada',
        body: 'El restaurante no aceptó tu solicitud esta vez. Hay más trabajos disponibles.',
        url: '/gigs',
        urgent: false,
      });
    }
    case 'marketplace.offer.expired': {
      const o = parse(event.type, event.data);
      if (o.kind === undefined) return [];
      return one(o.workerUserId, {
        template: o.kind === 'OFFER' ? 'offer.expired' : 'application.expired',
        title: o.kind === 'OFFER' ? 'Una oferta venció' : 'Una solicitud venció',
        body: o.kind === 'OFFER' ? 'La oferta de turno ya no está disponible.' : 'Tu solicitud venció sin respuesta.',
        url: '/applications',
        urgent: false,
      });
    }
    case 'marketplace.match.confirmed': {
      const m = parse(event.type, event.data);
      return one(m.workerUserId, {
        template: 'match.confirmed',
        title: 'Turno confirmado',
        body: 'Tu turno quedó reservado. El restaurante puede contactarte para coordinar.',
        url: '/applications',
        urgent: false,
      });
    }
    case 'marketplace.match.failed': {
      const m = parse(event.type, event.data);
      return one(m.workerUserId, {
        template: 'match.failed',
        title: 'No se pudo confirmar el turno',
        body:
          m.reason === 'WORKER_BUSY'
            ? 'Ya tienes otro turno a esa hora, así que no se pudo reservar.'
            : 'El turno ya no está disponible.',
        url: '/applications',
        urgent: true,
      });
    }
    case 'payments.payout.created': {
      const p = parse(event.type, event.data);
      return one(p.workerUserId, {
        template: 'payout.created',
        title: 'Pago enviado',
        body: 'Se envió el pago de un turno trabajado.',
        url: '/applications',
        urgent: false,
      });
    }
    case 'payments.charge.failed': {
      const c = parse(event.type, event.data);
      const message = chargeFailedMessage(c);
      return ownerIds.map((userId) => ({ userId, message }));
    }
    case 'workforce.time_off.requested': {
      const t = parse(event.type, event.data);
      const message: Message = {
        template: 'time_off.requested',
        title: 'Nueva solicitud de tiempo libre',
        body: `Pidieron tiempo libre ${rangeOf(t.startAt, t.endAt)}. Revísalo en Solicitudes.`,
        url: `/schedule/${t.restaurantId}/requests`,
        urgent: false,
      };
      return ownerMessages(ownerIds, t.userId, message);
    }
    case 'workforce.time_off.approved': {
      const t = parse(event.type, event.data);
      return one(t.userId, {
        template: 'time_off.approved',
        title: 'Tiempo libre aprobado',
        body: `Aprobaron tu tiempo libre ${rangeOf(t.startAt, t.endAt)}.`,
        url: '/me/time-off',
        urgent: false,
      });
    }
    case 'workforce.time_off.rejected': {
      const t = parse(event.type, event.data);
      return one(t.userId, {
        template: 'time_off.rejected',
        title: 'Tiempo libre no aprobado',
        body: `No aprobaron tu tiempo libre ${rangeOf(t.startAt, t.endAt)}.`,
        url: '/me/time-off',
        urgent: false,
      });
    }
    case 'workforce.time_off.cancelled':
      return []; // The requester withdrew it themselves; nobody needs telling.
    case 'workforce.swap.requested': {
      const s = parse(event.type, event.data);
      const owners = ownerMessages(ownerIds, s.fromUserId, {
        template: 'swap.requested',
        title: 'Nueva solicitud de cambio de turno',
        body: `Piden cambiar el turno del ${whenOf(s.shiftStartAt)}. Revísalo en Solicitudes.`,
        url: `/schedule/${s.restaurantId}/requests`,
        urgent: false,
      });
      // The colleague offered the shift is told too; the restaurant still decides.
      const colleague = one(s.toUserId, {
        template: 'swap.offered',
        title: 'Te pidieron cubrir un turno',
        body: `Te pidieron cubrir el turno del ${whenOf(s.shiftStartAt)}. El restaurante decide.`,
        url: '/me/time-off',
        urgent: false,
      });
      return [...owners, ...colleague];
    }
    case 'workforce.swap.approved': {
      const s = parse(event.type, event.data);
      return one(s.fromUserId, {
        template: 'swap.approved',
        title: 'Cambio de turno aprobado',
        body: `Aprobaron el cambio de tu turno del ${whenOf(s.shiftStartAt)}.`,
        url: '/me/time-off',
        urgent: false,
      });
    }
    case 'workforce.swap.rejected': {
      const s = parse(event.type, event.data);
      return one(s.fromUserId, {
        template: 'swap.rejected',
        title: 'Cambio de turno no aprobado',
        body: `No aprobaron el cambio de tu turno del ${whenOf(s.shiftStartAt)}.`,
        url: '/me/time-off',
        urgent: false,
      });
    }
    case 'workforce.swap.cancelled': {
      const s = parse(event.type, event.data);
      return one(s.toUserId, {
        template: 'swap.cancelled',
        title: 'Cambio de turno cancelado',
        body: `Se canceló la solicitud para cubrir el turno del ${whenOf(s.shiftStartAt)}.`,
        url: '/me/time-off',
        urgent: false,
      });
    }
    default:
      return [];
  }
}

/** "del 6 mar, 6:00 p. m. al 8 mar, 2:00 p. m." in Puerto Rico time. */
function rangeOf(startAt: string, endAt: string): string {
  return `del ${whenOf(startAt)} al ${whenOf(endAt)}`;
}

/** One message per active owner, except the person who asked (they do not need to hear about their own request). */
function ownerMessages(ownerIds: readonly string[], requesterUserId: string | null, message: Message): Notification[] {
  return ownerIds.filter((userId) => userId !== requesterUserId).map((userId) => ({ userId, message }));
}

/** How long before a shift starts its reminder goes out. */
export const REMINDER_LEAD_MS = 2 * 3_600_000;

export interface ReminderPlan {
  shiftId: string;
  /** The reminder to keep for this shift, or undefined to drop any pending one (cancelled, unassigned, too soon). */
  keep?: { userId: string; eventId: string; sendAfter: Date; message: Message };
}

const SHIFT_EVENTS = ['workforce.shift.published', 'workforce.shift.assigned', 'workforce.shift.changed', 'workforce.shift.cancelled'] as const;

/**
 * Shift reminders (Gate M7). Every shift event restates who works the shift and when, so the latest one decides
 * the single pending reminder for that shift. The reminder's key includes the start time: a moved shift gets a
 * new reminder even if the old one was already sent. Reminders are urgent (a 6:00 shift reminds at 4:00).
 */
export function reminderPlan(event: EventEnvelope, now: Date): ReminderPlan | null {
  if (!(SHIFT_EVENTS as readonly string[]).includes(event.type)) return null;
  const s = parse('workforce.shift.assigned', event.data);
  // A draft has no reminder either: staff hear about it only once it is published (T1504).
  if (event.type === 'workforce.shift.cancelled' || !s.userId || s.status === 'DRAFT') return { shiftId: s.shiftId };
  const sendAfter = new Date(new Date(s.startAt).getTime() - REMINDER_LEAD_MS);
  if (sendAfter.getTime() <= now.getTime()) return { shiftId: s.shiftId };
  return {
    shiftId: s.shiftId,
    keep: {
      userId: s.userId,
      eventId: `${reminderPrefix(s.shiftId)}${s.startAt}`,
      sendAfter,
      message: {
        template: 'shift.reminder',
        title: 'Tu turno empieza pronto',
        body: `Tu turno empieza el ${whenOf(s.startAt)}.`,
        url: '/me/shifts',
        urgent: true,
      },
    },
  };
}

export const reminderPrefix = (shiftId: string) => `reminder:${shiftId}:`;
