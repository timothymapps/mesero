// Loaders for time off and swaps (T1505). Workforce scopes the lists by the token: staff see only their own requests,
// managers (shifts:write) the whole restaurant. The staff page also filters to the caller's own staff id, so an owner
// or manager on their own page never sees colleagues' requests (or their reasons) there.
import 'server-only';
import { POSITION_LABELS, type ShiftDto, type StaffDto, type SwapDto, type TimeOffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { formatWindow } from 'components/gigs/format';
import { workforce, type CallContext } from 'server/clients';

/** Upcoming shifts a person may offer for a swap: the next 30 days. */
export const SWAP_WINDOW_DAYS = 30;

export interface MySwapRow {
  swap: SwapDto;
  direction: 'out' | 'in';
  otherName: string;
  shiftLabel: string;
}

export interface MyRequests {
  timeOff: TimeOffDto[];
  swaps: MySwapRow[];
  /** The caller's upcoming published shifts, for "Pasar un turno". */
  shifts: { id: string; label: string }[];
  /** Active colleagues (not the caller). */
  colleagues: { id: string; label: string }[];
}

export const shiftLabel = (s: Pick<ShiftDto, 'positionCode' | 'startAt' | 'endAt'>) =>
  `${formatWindow(s.startAt, s.endAt)} · ${POSITION_LABELS[s.positionCode]}`;

const nameOf = (staff: readonly StaffDto[], staffId: string | null) =>
  staff.find((s) => s.staffId === staffId)?.displayName ?? esPR.requests.owner.unknownPerson;

/** Shift labels by id, read one by one (Workforce 404s another restaurant's shift; those stay unlabeled). */
export async function shiftLabels(ctx: CallContext, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      try {
        out.set(id, shiftLabel(await workforce().getShift(ctx, id)));
      } catch {
        // Gone or not readable: shown as "Turno no disponible".
      }
    }),
  );
  return out;
}

/** The caller's own requests and swap options in one restaurant. `staffId` is their membership id there. */
export async function loadMyRequests(ctx: CallContext, restaurantId: string, staffId: string, now: Date = new Date()): Promise<MyRequests> {
  const to = new Date(now.getTime() + SWAP_WINDOW_DAYS * 86_400_000);
  const [timeOff, swaps, staff, shifts] = await Promise.all([
    workforce().listTimeOff(ctx, { restaurantId }),
    workforce().listSwaps(ctx, { restaurantId }),
    workforce().listStaff(ctx, { restaurantId }),
    workforce().listShifts(ctx, { restaurantId, staffId, from: now.toISOString(), to: to.toISOString(), limit: 100 }),
  ]);
  const mine = swaps.items.filter((s) => s.fromStaffId === staffId || s.toStaffId === staffId);
  const labels = await shiftLabels(ctx, mine.map((s) => s.shiftId));
  return {
    timeOff: timeOff.items.filter((t) => t.staffId === staffId).sort((a, b) => b.startAt.localeCompare(a.startAt)),
    swaps: mine.map((swap) => {
      const out = swap.fromStaffId === staffId;
      return {
        swap,
        direction: out ? 'out' : 'in',
        otherName: nameOf(staff.items, out ? swap.toStaffId : swap.fromStaffId),
        shiftLabel: labels.get(swap.shiftId) ?? esPR.requests.owner.unknownShift,
      };
    }),
    shifts: shifts.items
      .filter((s) => s.staffId === staffId && s.status === 'ASSIGNED' && s.source === 'SCHEDULE' && Date.parse(s.startAt) > now.getTime())
      .sort((a, b) => a.startAt.localeCompare(b.startAt))
      .map((s) => ({ id: s.id, label: shiftLabel(s) })),
    colleagues: staff.items
      .filter((s) => s.status === 'ACTIVE' && s.staffId !== staffId)
      .map((s) => ({ id: s.staffId, label: s.displayName })),
  };
}

export interface PendingTimeOffRow {
  request: TimeOffDto;
  name: string;
}
export interface PendingSwapRow {
  swap: SwapDto;
  fromName: string;
  toName: string;
  shiftLabel: string;
}

/** Owner/manager: the restaurant's pending time off and swaps, with names and shift labels. */
export async function loadPendingRequests(ctx: CallContext, restaurantId: string): Promise<{ timeOff: PendingTimeOffRow[]; swaps: PendingSwapRow[] }> {
  const [timeOff, swaps, staff] = await Promise.all([
    workforce().listTimeOff(ctx, { restaurantId, status: 'PENDING' }),
    workforce().listSwaps(ctx, { restaurantId, status: 'PENDING' }),
    workforce().listStaff(ctx, { restaurantId }),
  ]);
  const labels = await shiftLabels(ctx, swaps.items.map((s) => s.shiftId));
  return {
    timeOff: timeOff.items
      .filter((t) => t.restaurantId === restaurantId)
      .map((request) => ({ request, name: nameOf(staff.items, request.staffId) })),
    swaps: swaps.items.map((swap) => ({
      swap,
      fromName: nameOf(staff.items, swap.fromStaffId),
      toName: nameOf(staff.items, swap.toStaffId),
      shiftLabel: labels.get(swap.shiftId) ?? esPR.requests.owner.unknownShift,
    })),
  };
}
