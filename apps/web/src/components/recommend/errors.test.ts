import { esPR } from '@mesero/ui/i18n';
import { describe, expect, it } from 'vitest';
import { forYouErrorMessage, gapsErrorMessage } from './errors';

describe('recommendation error copy', () => {
  it('UNAVAILABLE (or an unreachable service) asks to try again later', () => {
    expect(gapsErrorMessage('UNAVAILABLE')).toBe('No pudimos revisar la disponibilidad ahora. Intenta de nuevo en unos minutos.');
    expect(gapsErrorMessage(null)).toBe(esPR.recommend.fillGaps.errors.UNAVAILABLE);
    expect(forYouErrorMessage('UNAVAILABLE')).toBe(esPR.recommend.forYou.unavailable);
  });

  it('a posting that is not open or not found has its own message; anything else is generic', () => {
    expect(gapsErrorMessage('CONFLICT')).toBe('Ese turno ya no está abierto.');
    expect(gapsErrorMessage('NOT_FOUND')).toBe('No encontramos ese turno.');
    expect(gapsErrorMessage('INTERNAL')).toBe(esPR.recommend.fillGaps.errors.generic);
  });
});
