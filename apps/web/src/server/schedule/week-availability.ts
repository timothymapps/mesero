// What the board shows about people for one week (T1600): the availability each ACTIVE staff member shared with
// this restaurant (Calendar) and their approved days off (Workforce). Both are advisory: if a service cannot be read,
// the board still loads, without that part (`people: null`, or no days off, and `incomplete: true`).
// Only shared data comes back: someone who never shared is `shared: false` with no windows and no busy time; busy time
// elsewhere carries no restaurant, kind or name. Time-off reasons are dropped here and never reach the browser.
import 'server-only';
import type { StaffDto } from '@mesero/contracts';
import type { BoardAvailability, BoardTimeOff, StaffAvailability } from 'components/schedule/adapter';
import { calendar, ServiceError, ServiceUnavailableError, workforce, type CallContext } from 'server/clients';

/** Calendar takes at most this many people per call. */
const CHUNK = 100;

export interface WeekAvailability extends BoardAvailability {
  /** True when a part could not be loaded (the board says so; conflicts of that kind are not shown). */
  incomplete: boolean;
}

const isServiceFailure = (e: unknown) => e instanceof ServiceError || e instanceof ServiceUnavailableError;

async function loadPeople(
  ctx: CallContext,
  restaurantId: string,
  staff: readonly StaffDto[],
  from: string,
  to: string,
): Promise<Record<string, StaffAvailability>> {
  const active = staff.filter((s) => s.status === 'ACTIVE');
  const staffOf = new Map<string, string[]>();
  for (const s of active) staffOf.set(s.userId, [...(staffOf.get(s.userId) ?? []), s.staffId]);
  const userIds = [...staffOf.keys()];
  const people: Record<string, StaffAvailability> = {};
  for (let i = 0; i < userIds.length; i += CHUNK) {
    const res = await calendar().teamAvailability(ctx, {
      restaurantId,
      userIds: userIds.slice(i, i + CHUNK),
      startAt: from,
      endAt: to,
    });
    for (const p of res.people) {
      for (const staffId of staffOf.get(p.userId) ?? []) {
        people[staffId] = p.shared ? { shared: true, windows: p.windows, busy: p.busy } : { shared: false, windows: [], busy: [] };
      }
    }
  }
  return people;
}

async function loadTimeOff(ctx: CallContext, restaurantId: string, from: string, to: string): Promise<BoardTimeOff[]> {
  const res = await workforce().listTimeOff(ctx, { restaurantId, status: 'APPROVED', from, to });
  return res.items
    .filter((t) => t.status === 'APPROVED')
    .map((t) => ({ staffId: t.staffId, startAt: t.startAt, endAt: t.endAt }));
}

export async function loadWeekAvailability(
  ctx: CallContext,
  restaurantId: string,
  staff: readonly StaffDto[],
  from: string,
  to: string,
): Promise<WeekAvailability> {
  const [people, timeOff] = await Promise.allSettled([
    loadPeople(ctx, restaurantId, staff, from, to),
    loadTimeOff(ctx, restaurantId, from, to),
  ]);
  for (const r of [people, timeOff]) {
    if (r.status === 'rejected' && !isServiceFailure(r.reason)) throw r.reason;
  }
  return {
    people: people.status === 'fulfilled' ? people.value : null,
    timeOff: timeOff.status === 'fulfilled' ? timeOff.value : [],
    incomplete: people.status === 'rejected' || timeOff.status === 'rejected',
  };
}
