// Positions (T304, T1000): the restaurant's roles. The DB column is `label`; the API calls it `name`.
// A position is never deleted (shifts reference it by id): it is archived, which hides it from the
// default list and refuses it for new shifts, while its existing shifts keep listing and publishing.
import { CreatePositionBody, ListPositionsQuery, UpdatePositionBody, type PositionDto } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { isUniqueViolation, parseInput, WorkforceError } from '../shifts/errors';
import type { Actor, Result } from '../shifts/service';

type PositionRow = { id: string; restaurantId: string; code: PositionDto['code']; label: string; archivedAt: Date | null };

const toDto = (p: PositionRow): PositionDto => ({
  id: p.id,
  restaurantId: p.restaurantId,
  code: p.code,
  name: p.label,
  archived: p.archivedAt !== null,
});

const DUPLICATE = 'a position with this code and name already exists';

export async function listPositions(
  prisma: PrismaClient,
  actor: Actor,
  rawQuery: unknown,
): Promise<{ items: PositionDto[] }> {
  const q = parseInput(ListPositionsQuery, rawQuery);
  if (!actor.tenantId || actor.tenantId !== q.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const rows = await prisma.position.findMany({
    where: { restaurantId: q.restaurantId, ...(q.includeArchived === 'true' ? {} : { archivedAt: null }) },
    orderBy: [{ code: 'asc' }, { label: 'asc' }],
  });
  return { items: rows.map(toDto) };
}

export async function createPosition(prisma: PrismaClient, actor: Actor, input: unknown): Promise<Result<PositionDto>> {
  const body = parseInput(CreatePositionBody, input);
  if (!actor.tenantId || actor.tenantId !== body.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  try {
    const row = await prisma.position.create({
      data: { restaurantId: body.restaurantId, code: body.code, label: body.name },
    });
    return { status: 201, body: toDto(row) };
  } catch (e) {
    if (isUniqueViolation(e)) throw new WorkforceError('CONFLICT', DUPLICATE);
    throw e;
  }
}

/**
 * Renames and/or archives (archived: true) or restores (archived: false) a position.
 * Another restaurant's position is NOT_FOUND (no existence leak). A rename onto an existing code + name is CONFLICT.
 * Archiving an already archived position keeps its original `archived_at`.
 */
export async function updatePosition(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  input: unknown,
): Promise<Result<PositionDto>> {
  const body = parseInput(UpdatePositionBody, input);
  const current = await prisma.position.findUnique({ where: { id } });
  if (!current || !actor.tenantId || current.restaurantId !== actor.tenantId) throw new WorkforceError('NOT_FOUND');
  const archivedAt =
    body.archived === undefined ? undefined : body.archived ? (current.archivedAt ?? new Date()) : null;
  try {
    const row = await prisma.position.update({
      where: { id: current.id },
      data: {
        ...(body.name !== undefined ? { label: body.name } : {}),
        ...(archivedAt !== undefined ? { archivedAt } : {}),
      },
    });
    return { status: 200, body: toDto(row) };
  } catch (e) {
    if (isUniqueViolation(e)) throw new WorkforceError('CONFLICT', DUPLICATE);
    throw e;
  }
}
