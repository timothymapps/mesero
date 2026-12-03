// Read queries for shifts (T302). Tenant-checked like the domain: other tenants' shifts look missing.
import { ListShiftsQuery, type ShiftDto } from '@mesero/contracts';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { parseInput, WorkforceError } from './errors';
import { toDto, type Actor } from './service';

export interface ShiftPage {
  items: ShiftDto[];
  nextCursor: string | null;
}

interface CursorPos {
  /** startAt of the last item, ISO. */
  s: string;
  /** id of the last item. */
  i: string;
}

const encodeCursor = (pos: CursorPos): string => Buffer.from(JSON.stringify(pos), 'utf8').toString('base64url');

/** Opaque cursor → position; anything that is not one of ours is VALIDATION. */
function decodeCursor(raw: string): CursorPos {
  const bad = () => new WorkforceError('VALIDATION', 'invalid cursor', { cursor: 'invalid cursor' });
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw bad();
  }
  const o = parsed as Partial<CursorPos> | null;
  if (!o || typeof o !== 'object' || typeof o.i !== 'string' || typeof o.s !== 'string') throw bad();
  if (Number.isNaN(Date.parse(o.s))) throw bad();
  return { s: o.s, i: o.i };
}

export async function listShifts(prisma: PrismaClient, actor: Actor, rawQuery: unknown): Promise<ShiftPage> {
  const q = parseInput(ListShiftsQuery, rawQuery);
  if (!actor.tenantId || actor.tenantId !== q.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const from = new Date(q.from);
  const to = new Date(q.to);
  if (!(to > from)) throw new WorkforceError('VALIDATION', 'to must be after from', { to: 'must be after from' });
  if (q.open && q.staffId) {
    throw new WorkforceError('VALIDATION', 'staffId and open=true are exclusive', { open: 'exclusive with staffId' });
  }

  const conditions: Prisma.ShiftWhereInput[] = [
    { restaurantId: q.restaurantId },
    { startAt: { lt: to } },
    { endAt: { gt: from } },
  ];
  if (q.staffId) conditions.push({ staffId: q.staffId });
  if (q.open) conditions.push({ staffId: null });
  if (q.status) conditions.push({ status: q.status });
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    const s = new Date(c.s);
    conditions.push({ OR: [{ startAt: { gt: s } }, { startAt: s, id: { gt: c.i } }] });
  }

  const rows = await prisma.shift.findMany({
    where: { AND: conditions },
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    take: q.limit + 1,
  });
  const hasMore = rows.length > q.limit;
  const page = hasMore ? rows.slice(0, q.limit) : rows;
  const items = await Promise.all(page.map((row) => toDto(prisma, row)));
  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? encodeCursor({ s: last.startAt.toISOString(), i: last.id }) : null;
  return { items, nextCursor };
}

/** One shift of the actor's tenant; anything else (including other tenants' shifts) is NOT_FOUND. */
export async function getShift(prisma: PrismaClient, actor: Actor, shiftId: string): Promise<ShiftDto> {
  const row = await prisma.shift.findUnique({ where: { id: shiftId } });
  if (!row || !actor.tenantId || row.restaurantId !== actor.tenantId) throw new WorkforceError('NOT_FOUND');
  return toDto(prisma, row);
}
