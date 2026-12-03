// Enums are duplicated per service schema and kept in sync with @mesero/contracts (docs/plan/schemas.md conventions).
import { PositionCode, RequestStatus, ShiftSource, ShiftStatus } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import * as prismaEnums from '../generated/prisma/enums';

describe('workforce enums match @mesero/contracts', () => {
  it.each([
    ['PositionCode', prismaEnums.PositionCode, PositionCode.options],
    ['ShiftStatus', prismaEnums.ShiftStatus, ShiftStatus.options],
    ['ShiftSource', prismaEnums.ShiftSource, ShiftSource.options],
    ['RequestStatus', prismaEnums.RequestStatus, RequestStatus.options],
  ] as const)('%s', (_name, prismaEnum, contract) => {
    expect(Object.values(prismaEnum).sort()).toEqual([...contract].sort());
  });
});
