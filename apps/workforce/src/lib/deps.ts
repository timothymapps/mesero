import type { CalendarClient } from '../server/shifts/calendar';
import { InMemoryCalendar } from '../server/shifts/calendar';
import type { ShiftDeps } from '../server/shifts/service';
import { db } from './db';
import { env } from './env';

/**
 * Calendar does not exist until M4 (T401). Until then a deployed Workforce refuses any change that needs
 * occupancy (assign, staffed create, moving a staffed shift) with 503 UNAVAILABLE instead of pretending: an
 * in-memory stub per server instance would let two instances double-book a person.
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

let calendar: CalendarClient | undefined;

function calendarClient(): CalendarClient {
  // TODO(T401): HTTP client for apps/calendar when CALENDAR_URL is set.
  calendar ??= env().NODE_ENV === 'production' ? new CalendarNotConfigured() : new InMemoryCalendar();
  return calendar;
}

/** Dependencies of the shift service for route handlers. Tests replace this module with vi.mock. */
export function shiftDeps(): ShiftDeps {
  return { prisma: db(), calendar: calendarClient() };
}
