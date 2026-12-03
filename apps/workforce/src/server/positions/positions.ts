// Positions (T304): the restaurant's roles. The DB column is `label`; the API calls it `name`.
import { CreatePositionBody, ListPositionsQuery, type PositionDto } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { isUniqueViolation, parseInput, WorkforceError } from '../shifts/errors';
import type { Actor, Result } from '../shifts/service';

type PositionRow = { id: string; restaurantId: string; code: PositionDto['code']; label: string };

const toDto = (p: PositionRow): PositionDto => ({
  id: p.id,
  restaurantId: p.restaurantId,
  code: p.code,
  name: p.label,
});

export async function listPositions(
  prisma: PrismaClient,
  actor: Actor,
  rawQuery: unknown,
): Promise<{ items: PositionDto[] }> {
  const q = parseInput(ListPositionsQuery, rawQuery);
  if (!actor.tenantId || actor.tenantId !== q.restaurantId) throw new WorkforceError('FORBIDDEN_TENANT');
  const rows = await prisma.position.findMany({
    where: { restaurantId: q.restaurantId },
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
    if (isUniqueViolation(e)) throw new WorkforceError('CONFLICT', 'a position with this code and name already exists');
    throw e;
  }
}
