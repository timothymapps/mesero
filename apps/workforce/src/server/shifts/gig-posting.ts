// "Publicar como gig" (T1505): an open schedule shift becomes the shift of a Marketplace posting, so a gap posted from
// Horario never gets a second, separate GIG shift. Marketplace only (the routes refuse other issuers).
//
//   post:   SCHEDULE, no person, DRAFT/PUBLISHED, starts in the future and inside the horizon → source GIG with the
//           owner's rate (the posting's rate). Same id, same position, same times; the booking saga (bookGigShift)
//           then works on it unchanged. Repeating the call on a shift that is already an unbooked GIG updates the rate
//           and answers 200 (a retry after Marketplace failed to store the posting).
//   unpost: the posting was cancelled → back to an open SCHEDULE shift (rate cleared). Already SCHEDULE or CANCELLED
//           is success (nothing to undo). A booked shift (has a person) is CONFLICT: the gig has happened.
// Both write the change and a workforce.shift.changed event in one transaction, version-checked.
import { BEYOND_HORIZON_MESSAGE, isBeyondHorizon, PostShiftAsGigBody, type ShiftDto } from '@mesero/contracts';
import { enqueue, prismaTx } from '@mesero/events';
import type { Prisma } from '../../generated/prisma/client';
import { parseInput, WorkforceError } from './errors';
import { toDto, workforceTx, type Actor, type Result, type ShiftDeps } from './service';

const OPEN_UNSTAFFED = new Set(['DRAFT', 'PUBLISHED']);

async function changed(tx: Prisma.TransactionClient, dto: ShiftDto): Promise<void> {
  await enqueue(prismaTx(tx), {
    type: 'workforce.shift.changed',
    aggregateId: dto.id,
    aggregateVersion: dto.version,
    tenantId: dto.restaurantId,
    data: {
      shiftId: dto.id,
      restaurantId: dto.restaurantId,
      staffId: dto.staffId,
      userId: dto.userId,
      startAt: dto.startAt,
      endAt: dto.endAt,
      positionId: dto.positionId,
      version: dto.version,
    },
  });
}

async function loadOwn(deps: ShiftDeps, actor: Actor, shiftId: string) {
  const s = await deps.prisma.shift.findUnique({ where: { id: shiftId } });
  // Other tenants' shifts are indistinguishable from missing ones.
  if (!s || !actor.tenantId || s.restaurantId !== actor.tenantId) throw new WorkforceError('NOT_FOUND');
  return s;
}

async function update(
  deps: ShiftDeps,
  shiftId: string,
  version: number,
  data: Prisma.ShiftUncheckedUpdateManyInput,
): Promise<ShiftDto> {
  return workforceTx(deps.prisma, async (tx) => {
    const { count } = await tx.shift.updateMany({ where: { id: shiftId, version }, data: { ...data, version: { increment: 1 } } });
    if (count === 0) throw new WorkforceError('CONFLICT', 'shift was changed; reload');
    const dto = await toDto(tx, await tx.shift.findUniqueOrThrow({ where: { id: shiftId } }));
    await changed(tx, dto);
    return dto;
  });
}

export async function postShiftAsGig(
  deps: ShiftDeps,
  actor: Actor,
  shiftId: string,
  input: unknown,
  now: Date = new Date(),
): Promise<Result<ShiftDto>> {
  const body = parseInput(PostShiftAsGigBody, input);
  const before = await loadOwn(deps, actor, shiftId);
  if (!OPEN_UNSTAFFED.has(before.status)) throw new WorkforceError('CONFLICT', `shift is ${before.status}`);
  if (before.staffId) throw new WorkforceError('CONFLICT', 'shift already has a person');
  if (!(before.startAt > now)) throw new WorkforceError('UNPROCESSABLE', 'shift has already started');
  if (isBeyondHorizon(before.startAt, now)) throw new WorkforceError('BEYOND_HORIZON', BEYOND_HORIZON_MESSAGE);
  const note = body.note !== undefined ? { note: body.note } : {};
  if (before.source === 'GIG') {
    // Retry: already the gig's shift. Keep it in step with the rate the posting is being created with.
    if (before.hourlyRateCents === body.hourlyRateCents && (body.note === undefined || body.note === before.note)) {
      return { status: 200, body: await toDto(deps.prisma, before) };
    }
    return { status: 200, body: await update(deps, shiftId, before.version, { hourlyRateCents: body.hourlyRateCents, ...note }) };
  }
  const dto = await update(deps, shiftId, before.version, { source: 'GIG', hourlyRateCents: body.hourlyRateCents, ...note });
  return { status: 200, body: dto };
}

export async function unpostGigShift(deps: ShiftDeps, actor: Actor, shiftId: string): Promise<Result<ShiftDto>> {
  const before = await loadOwn(deps, actor, shiftId);
  if (before.source === 'SCHEDULE' || before.status === 'CANCELLED') return { status: 200, body: await toDto(deps.prisma, before) };
  if (before.staffId || !OPEN_UNSTAFFED.has(before.status)) throw new WorkforceError('CONFLICT', 'the gig is booked');
  const dto = await update(deps, shiftId, before.version, { source: 'SCHEDULE', hourlyRateCents: null });
  return { status: 200, body: dto };
}
