// Who is told about an event, and what they are told (T700). Pure: no I/O.
//
// Recipients are the people named in the payload. Restaurant-side recipients (an owner told that a worker
// applied or accepted) need a membership-role read model that Notifications does not have yet, so those
// events have no recipient for now (MIGRATION_STATE follow-up). `marketplace.posting.*` ("matching workers")
// also waits: choosing workers is Marketplace's recommendation job, not something to recompute here.
//
// Messages carry no personal data: no names, no phone numbers, no amounts beyond the hourly rate the worker
// was offered. Every message links to the page where the person can act.
import { EVENT_PAYLOADS, type EventEnvelope, type EventType } from '@mesero/contracts';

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

type Payload<T extends EventType> = ReturnType<(typeof EVENT_PAYLOADS)[T]['parse']>;

function parse<T extends EventType>(type: T, data: unknown): Payload<T> {
  return EVENT_PAYLOADS[type].parse(data) as Payload<T>;
}

function one(userId: string | null | undefined, message: Message): Notification[] {
  return userId ? [{ userId, message }] : [];
}

/** The notifications an event produces; empty for types Notifications does not tell anyone about. */
export function notificationsFor(event: EventEnvelope): Notification[] {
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
      return one(s.userId, {
        template: 'shift.changed',
        title: 'Tu turno cambió',
        body: `Nuevo horario: ${whenOf(s.startAt)}.`,
        url: '/me/shifts',
        urgent: true,
      });
    }
    case 'workforce.shift.cancelled': {
      const s = parse(event.type, event.data);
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
        body: `Un restaurante te ofrece un turno a ${rate(o.hourlyRateCents)}. Responde antes de que venza.`,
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
    default:
      return [];
  }
}
