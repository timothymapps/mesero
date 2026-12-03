// Enums are duplicated per service schema and kept in sync with @mesero/contracts (docs/plan/schemas.md conventions).
import { OccupancyKind, RuleKind } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import * as prismaEnums from '../generated/prisma/enums';

describe('calendar enums match @mesero/contracts', () => {
  it.each([
    ['OccupancyKind', prismaEnums.OccupancyKind, OccupancyKind.options],
    ['RuleKind', prismaEnums.RuleKind, RuleKind.options],
  ] as const)('%s', (_name, prismaEnum, contract) => {
    expect(Object.values(prismaEnum).sort()).toEqual([...contract].sort());
  });
});
