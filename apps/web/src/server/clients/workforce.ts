// Typed Workforce client (T500). docs/plan/api.md "Workforce". Every response is validated by its contract.
import { page } from '@mesero/contracts';
import {
  HoursDto,
  PositionDto,
  PositionList,
  PublishShiftsResult,
  ShiftDto,
  StaffList,
  SwapDto,
  SwapList,
  TimeOffDto,
  TimeOffList,
  AssignShiftBody,
  CreateShiftBody,
  PatchShiftBody,
  UpdatePositionBody,
  type PositionDto as PositionDtoT,
} from '@mesero/contracts';
import { callService, type CallContext, type ServiceConfig } from './http';

/** Request bodies use the schemas' input types: defaulted fields (e.g. `source`) may be omitted. */
// Structural (`_input`) because web and contracts may resolve different zod copies.
type In<T> = T extends { _input: infer I } ? I : never;

const ShiftPage = page(ShiftDto);

export interface ListShiftsParams {
  restaurantId: string;
  from: string;
  to: string;
  staffId?: string;
  status?: string;
  open?: boolean;
  limit?: number;
  cursor?: string;
}

export function workforceClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'workforce' };
  return {
    listShifts: (ctx: CallContext, q: ListShiftsParams) =>
      callService(c, ctx, { method: 'GET', path: '/shifts', query: { ...q }, schema: ShiftPage }),
    getShift: (ctx: CallContext, id: string) =>
      callService(c, ctx, { method: 'GET', path: `/shifts/${encodeURIComponent(id)}`, schema: ShiftDto }),
    createShift: (ctx: CallContext, body: In<typeof CreateShiftBody>, idempotencyKey: string) =>
      callService(c, ctx, { method: 'POST', path: '/shifts', json: body, idempotencyKey, schema: ShiftDto }),
    updateShift: (ctx: CallContext, id: string, body: In<typeof PatchShiftBody>, idempotencyKey: string) =>
      callService(c, ctx, { method: 'PATCH', path: `/shifts/${encodeURIComponent(id)}`, json: body, idempotencyKey, schema: ShiftDto }),
    cancelShift: (ctx: CallContext, id: string) =>
      callService(c, ctx, { method: 'DELETE', path: `/shifts/${encodeURIComponent(id)}`, schema: ShiftDto }),
    assignShift: (ctx: CallContext, id: string, body: In<typeof AssignShiftBody>, idempotencyKey: string) =>
      callService(c, ctx, {
        method: 'POST',
        path: `/shifts/${encodeURIComponent(id)}/assign`,
        json: body,
        idempotencyKey,
        schema: ShiftDto,
      }),
    unassignShift: (ctx: CallContext, id: string, body: { version: number }, idempotencyKey: string) =>
      callService(c, ctx, {
        method: 'POST',
        path: `/shifts/${encodeURIComponent(id)}/unassign`,
        json: body,
        idempotencyKey,
        schema: ShiftDto,
      }),
    publishShifts: (ctx: CallContext, body: { restaurantId: string; from: string; to: string }, idempotencyKey: string) =>
      callService(c, ctx, { method: 'POST', path: '/shifts/publish', json: body, idempotencyKey, schema: PublishShiftsResult }),
    listStaff: (ctx: CallContext, q: { restaurantId: string; status?: string }) =>
      callService(c, ctx, { method: 'GET', path: '/staff', query: { ...q }, schema: StaffList }),
    /** Active positions only, unless `includeArchived` (the positions screen shows archived ones too). */
    listPositions: (ctx: CallContext, q: { restaurantId: string; includeArchived?: boolean }) =>
      callService(c, ctx, {
        method: 'GET',
        path: '/positions',
        query: { restaurantId: q.restaurantId, ...(q.includeArchived ? { includeArchived: 'true' } : {}) },
        schema: PositionList,
      }),
    createPosition: (ctx: CallContext, body: { restaurantId: string; code: PositionDtoT['code']; name: string }) =>
      callService(c, ctx, { method: 'POST', path: '/positions', json: body, schema: PositionDto }),
    /** Rename and/or archive (true) / restore (false). 404 for another restaurant's position, 409 on a duplicate name. */
    updatePosition: (ctx: CallContext, id: string, body: In<typeof UpdatePositionBody>) =>
      callService(c, ctx, { method: 'PATCH', path: `/positions/${encodeURIComponent(id)}`, json: body, schema: PositionDto }),
    hours: (ctx: CallContext, q: { restaurantId: string; from: string; to: string; staffId?: string }) =>
      callService(c, ctx, { method: 'GET', path: '/hours', query: { ...q }, schema: HoursDto }),
    listTimeOff: (ctx: CallContext, q: { restaurantId: string; status?: string; from?: string; to?: string }) =>
      callService(c, ctx, { method: 'GET', path: '/time-off', query: { ...q }, schema: TimeOffList }),
    createTimeOff: (ctx: CallContext, body: { restaurantId: string; startAt: string; endAt: string; reason?: string }) =>
      callService(c, ctx, { method: 'POST', path: '/time-off', json: body, schema: TimeOffDto }),
    decideTimeOff: (ctx: CallContext, id: string, decision: 'APPROVED' | 'DENIED') =>
      callService(c, ctx, {
        method: 'POST',
        path: `/time-off/${encodeURIComponent(id)}/decision`,
        json: { decision },
        schema: TimeOffDto,
      }),
    /** T1505: the requester withdraws their own pending request. */
    cancelTimeOff: (ctx: CallContext, id: string) =>
      callService(c, ctx, { method: 'POST', path: `/time-off/${encodeURIComponent(id)}/cancel`, schema: TimeOffDto }),
    listSwaps: (ctx: CallContext, q: { restaurantId: string; status?: string }) =>
      callService(c, ctx, { method: 'GET', path: '/swaps', query: { ...q }, schema: SwapList }),
    createSwap: (ctx: CallContext, body: { shiftId: string; toStaffId: string }) =>
      callService(c, ctx, { method: 'POST', path: '/swaps', json: body, schema: SwapDto }),
    decideSwap: (ctx: CallContext, id: string, decision: 'APPROVED' | 'DENIED') =>
      callService(c, ctx, {
        method: 'POST',
        path: `/swaps/${encodeURIComponent(id)}/decision`,
        json: { decision },
        schema: SwapDto,
      }),
    /** T1505: the person who asked withdraws their own pending swap. */
    cancelSwap: (ctx: CallContext, id: string) =>
      callService(c, ctx, { method: 'POST', path: `/swaps/${encodeURIComponent(id)}/cancel`, schema: SwapDto }),
  };
}

export type WorkforceClient = ReturnType<typeof workforceClient>;
