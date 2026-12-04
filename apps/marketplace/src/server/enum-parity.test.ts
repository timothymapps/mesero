// Enums are duplicated per service schema and kept in sync with @mesero/contracts (docs/plan/schemas.md conventions).
import { MatchStatus, OfferKind, OfferStatus, PositionCode, PostingStatus, RaterRole, TimeBand, TipPolicy } from '@mesero/contracts';
import { describe, expect, it } from 'vitest';
import * as prismaEnums from '../generated/prisma/enums';

describe('marketplace enums match @mesero/contracts', () => {
  it.each([
    ['PositionCode', prismaEnums.PositionCode, PositionCode.options],
    ['TipPolicy', prismaEnums.TipPolicy, TipPolicy.options],
    ['TimeBand', prismaEnums.TimeBand, TimeBand.options],
    ['PostingStatus', prismaEnums.PostingStatus, PostingStatus.options],
    ['OfferKind', prismaEnums.OfferKind, OfferKind.options],
    ['OfferStatus', prismaEnums.OfferStatus, OfferStatus.options],
    ['MatchStatus', prismaEnums.MatchStatus, MatchStatus.options],
    ['RaterRole', prismaEnums.RaterRole, RaterRole.options],
  ] as const)('%s', (_name, prismaEnum, contract) => {
    expect(Object.values(prismaEnum).sort()).toEqual([...contract].sort());
  });
});
