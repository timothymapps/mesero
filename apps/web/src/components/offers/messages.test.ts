import { describe, expect, it } from 'vitest';
import {
  applyErrorMessage,
  cancelErrorMessage,
  matchMessage,
  offerErrorMessage,
  offerStatusLabel,
  ownerResponseErrorMessage,
  postingErrorMessage,
  resultMessage,
  workerResponseErrorMessage,
} from './messages';

describe('posting error mapping', () => {
  it.each([
    ['RATE_BELOW_MINIMUM', 'La tarifa está por debajo del mínimo permitido.'],
    ['UNPROCESSABLE', 'El restaurante todavía no aparece en el mercado. Intenta en unos minutos.'],
    ['UNAVAILABLE', 'No pudimos crear el turno ahora. Intenta de nuevo.'],
    ['VALIDATION', 'Revisa los datos del turno.'],
    ['PAYMENT_REQUIRED', 'Tienes un cobro pendiente. Actualiza tu tarjeta en Pagos para publicar turnos.'],
  ])('maps %s', (code, text) => {
    expect(postingErrorMessage(code)).toBe(text);
  });

  it('falls back to the unavailable copy for unknown codes', () => {
    expect(postingErrorMessage('INTERNAL')).toBe('No pudimos crear el turno ahora. Intenta de nuevo.');
  });
});

describe('other error mappings', () => {
  it('cancel', () => {
    expect(cancelErrorMessage('CONFLICT')).toBe('Este turno ya tiene a alguien confirmado.');
  });
  it('owner response', () => {
    expect(ownerResponseErrorMessage('CONFLICT')).toBe('Esta solicitud ya no está disponible.');
  });
  it('worker response', () => {
    expect(workerResponseErrorMessage('PAYOUTS_NOT_ENABLED')).toBe('Antes de aceptar, configura tus pagos.');
    expect(workerResponseErrorMessage('CONFLICT')).toBe('Esta oferta ya no está disponible.');
    expect(workerResponseErrorMessage('WORKER_BUSY')).toBe('Ya tienes un turno a esa hora.');
  });
  it('apply', () => {
    expect(applyErrorMessage('CONFLICT')).toBe('Ya aplicaste a este turno.');
    expect(applyErrorMessage('UNPROCESSABLE')).toBe('Primero crea tu perfil.');
    expect(applyErrorMessage('NOT_FOUND')).toBe('Este turno ya no está disponible.');
    expect(applyErrorMessage('WORKER_BUSY')).toBe('Ya tienes un turno a esa hora.');
  });
  it('offer from the worker card', () => {
    expect(offerErrorMessage('CONFLICT')).toBe('Ya le ofreciste este turno.');
    expect(offerErrorMessage('NOT_FOUND')).toBe('Esta persona ya no está disponible.');
  });
});

describe('match messages', () => {
  it('CONFIRMED', () => {
    expect(matchMessage('CONFIRMED')).toBe('¡Confirmado! El turno quedó asignado.');
  });
  it('RESERVING', () => {
    expect(matchMessage('RESERVING')).toBe('Confirmando… revisa en unos minutos.');
  });
  it('FAILED because the worker is busy', () => {
    expect(matchMessage('FAILED', 'WORKER_BUSY')).toBe('No se pudo confirmar: la persona ya tiene otro turno a esa hora.');
  });
  it('FAILED for any other reason', () => {
    expect(matchMessage('FAILED')).toBe('El turno ya no está disponible.');
    expect(matchMessage('FAILED', 'SHIFT_UNAVAILABLE')).toBe('El turno ya no está disponible.');
  });
  it('shows the match copy after an accept', () => {
    expect(resultMessage({ ok: true, key: 'accepted', matchStatus: 'CONFIRMED' })).toBe('¡Confirmado! El turno quedó asignado.');
    expect(resultMessage({ ok: true, key: 'accepted', matchStatus: null })).toBe('Respuesta guardada.');
  });
  it('is empty before any submit', () => {
    expect(resultMessage(null)).toBeNull();
  });
});

describe('offerStatusLabel (T1818)', () => {
  it("an EXPIRED offer closed by someone else's acceptance is \"No seleccionada\"", () => {
    expect(offerStatusLabel({ status: 'EXPIRED', filledElsewhere: true })).toBe('No seleccionada');
  });

  it('a real expiry keeps "Vencida", and so does a producer that omits the field', () => {
    expect(offerStatusLabel({ status: 'EXPIRED', filledElsewhere: false })).toBe('Vencida');
    expect(offerStatusLabel({ status: 'EXPIRED' })).toBe('Vencida');
  });

  it('other statuses ignore the flag', () => {
    expect(offerStatusLabel({ status: 'APPLIED', filledElsewhere: true })).toBe('Solicitud pendiente');
    expect(offerStatusLabel({ status: 'DECLINED' })).toBe('Rechazada');
  });
});
