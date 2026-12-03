import type { CalendarClient } from '../server/shifts/calendar';
import { InMemoryCalendar } from '../server/shifts/calendar';
import type { ShiftDeps } from '../server/shifts/service';
import { HttpCalendarClient } from './calendar-http';
import { db } from './db';
import { env } from './env';

/**
 * Without CALENDAR_URL a deployed Workforce refuses any change that needs occupancy (assign, staffed create,
 * moving a staffed shift) with 503 UNAVAILABLE instead of pretending: an in-memory stub per server instance
 * would let two instances double-book a person.
 */
class CalendarNotConfigured implements CalendarClient {
  private fail(): never {
    throw new Error('calendar service is not configured');
  }
  reserve(): never {
    return this.fail();
  }
  commit(): never {
    return this.fail();
  }
  release(): never {
    return this.fail();
  }
}

const devCalendar = globalThis as unknown as { __workforceDevCalendar?: InMemoryCalendar };

/** The acting user and restaurant of the current request (route() guarantees both). */
export interface RequestActor {
  userId: string;
  tenantId: string;
}

function calendarClient(actor: RequestActor): CalendarClient {
  const cfg = env();
  if (cfg.CALENDAR_URL) {
    if (!cfg.SERVICE_JWT_PRIVATE_KEY) return new CalendarNotConfigured();
    return new HttpCalendarClient({
      baseUrl: cfg.CALENDAR_URL,
      privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
    });
  }
  if (cfg.NODE_ENV === 'production') return new CalendarNotConfigured();
  return (devCalendar.__workforceDevCalendar ??= new InMemoryCalendar());
}

/** Dependencies of the shift service for one request. Tests replace this module with vi.mock. */
export function shiftDeps(actor: RequestActor): ShiftDeps {
  return { prisma: db(), calendar: calendarClient(actor) };
}
