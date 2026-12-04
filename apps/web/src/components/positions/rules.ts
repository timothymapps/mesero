// Pure helpers for the positions screen (T1001). No 'use server' here: this file is also imported by client code.
import { POSITION_LABELS, type PositionCode, type PositionDto } from '@mesero/contracts';

/** The four positions a restaurant almost always needs. Their names are the Spanish labels. */
export const COMMON_POSITION_CODES = ['SERVER', 'BARTENDER', 'COOK', 'HOST'] as const satisfies readonly PositionCode[];

/**
 * The common positions that do not exist yet. A match is code + name, archived or not, so an archived
 * "Mesero/a" is never duplicated: it stays archived until the owner restores it.
 */
export function missingCommonPositions(existing: readonly Pick<PositionDto, 'code' | 'name'>[]): { code: PositionCode; name: string }[] {
  return COMMON_POSITION_CODES.filter((code) => !existing.some((p) => p.code === code && p.name === POSITION_LABELS[code])).map((code) => ({
    code,
    name: POSITION_LABELS[code],
  }));
}
