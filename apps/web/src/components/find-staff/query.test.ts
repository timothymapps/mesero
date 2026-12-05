// Find-staff query helpers (T604): typed filters, Puerto Rico time to UTC, and the cursor link.
import { describe, expect, it } from 'vitest';
import { formatWindow, townNames, workerName } from './format';
import { firstParam, hrefWithCursor, parseFilters, readFilterValues, zonedInstantIso, type FilterValues } from './query';
import { findStaffErrorMessage } from './errors';

const EMPTY: FilterValues = { positionCode: '', townCode: '', minRating: '', q: '', cuisine: '', day: '', start: '', end: '' };

describe('parseFilters', () => {
  it('no filters is a valid empty query', () => {
    const r = parseFilters(EMPTY);
    expect(r).toEqual({ ok: true, values: EMPTY, query: {} });
  });

  it('maps position, town, minRating and q', () => {
    const r = parseFilters({ ...EMPTY, positionCode: 'SERVER', townCode: 'SAN_JUAN', minRating: '4', q: 'ana' });
    expect(r).toMatchObject({ ok: true, query: { positionCode: 'SERVER', townCode: 'SAN_JUAN', minRating: 4, q: 'ana' } });
  });

  it('T1703: maps one known cuisine to cuisineType; an unknown one is invalid', () => {
    expect(parseFilters({ ...EMPTY, cuisine: 'MARISCOS' })).toMatchObject({ ok: true, query: { cuisineType: 'MARISCOS' } });
    expect(parseFilters({ ...EMPTY, cuisine: '' })).toMatchObject({ ok: true, query: {} });
    expect(parseFilters({ ...EMPTY, cuisine: 'PIZZA' }).ok).toBe(false);
  });

  it('rejects an unknown position, town or rating without calling the service', () => {
    expect(parseFilters({ ...EMPTY, positionCode: 'CEO' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, townCode: 'NOWHERE' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, minRating: '9' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, minRating: '4.5' }).ok).toBe(false);
  });

  it('converts a day and start/end time in Puerto Rico (UTC-4) to UTC instants', () => {
    const r = parseFilters({ ...EMPTY, day: '2027-03-05', start: '08:00', end: '12:30' });
    expect(r).toMatchObject({ ok: true, query: { from: '2027-03-05T12:00:00.000Z', to: '2027-03-05T16:30:00.000Z' } });
    expect(zonedInstantIso('2027-03-05', '00:00')).toBe('2027-03-05T04:00:00.000Z');
  });

  it('availability needs day, start and end together, with end after start on a real day', () => {
    expect(parseFilters({ ...EMPTY, day: '2027-03-05' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, day: '2027-03-05', start: '08:00' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, day: '2027-03-05', start: '12:00', end: '08:00' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, day: '2027-03-05', start: '12:00', end: '12:00' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, day: '2027-02-30', start: '08:00', end: '09:00' }).ok).toBe(false);
    expect(parseFilters({ ...EMPTY, day: '2027-03-05', start: '8:00', end: '09:00' }).ok).toBe(false);
  });
});

describe('readFilterValues and firstParam', () => {
  it('reads the first value of a repeated param and trims it', () => {
    expect(firstParam(['  x ', 'y'])).toBe('x');
    expect(firstParam(undefined)).toBe('');
    expect(readFilterValues({ q: ' ana ', positionCode: 'COOK' })).toMatchObject({ q: 'ana', positionCode: 'COOK', day: '', cuisine: '' });
    expect(readFilterValues({ cuisine: ' BAR ' })).toMatchObject({ cuisine: 'BAR' });
  });
});

describe('hrefWithCursor', () => {
  it('keeps the filters and adds the cursor', () => {
    const href = hrefWithCursor('/find-staff/r1', { ...EMPTY, positionCode: 'SERVER', q: 'ana y' }, 'CUR');
    expect(href).toBe('/find-staff/r1?positionCode=SERVER&q=ana+y&cursor=CUR');
  });
});

describe('display helpers', () => {
  it('shows first name and last initial only', () => {
    expect(workerName({ firstName: 'Ana', lastInitial: 'R' })).toBe('Ana R.');
  });

  it('skips unknown town codes', () => {
    expect(townNames(['SAN_JUAN', 'NOWHERE'])).toEqual(['San Juan']);
  });

  it('formats an availability window in Puerto Rico time', () => {
    const text = formatWindow('2027-03-05T12:00:00.000Z', '2027-03-05T16:30:00.000Z');
    expect(text).toContain('8:00');
    expect(text).toContain('12:30');
  });
});

describe('findStaffErrorMessage', () => {
  it('maps codes to Spanish copy and never shows the raw code', () => {
    expect(findStaffErrorMessage('VALIDATION')).toBe('Revisa los filtros e intenta de nuevo.');
    expect(findStaffErrorMessage('RATE_LIMITED')).toBe('Demasiadas búsquedas, espera un minuto.');
    expect(findStaffErrorMessage('INTERNAL')).toBe(findStaffErrorMessage(null));
    expect(findStaffErrorMessage(null)).toBe('La búsqueda no está disponible ahora. Intenta de nuevo en unos minutos.');
    expect(findStaffErrorMessage('FORBIDDEN_TENANT')).not.toMatch(/FORBIDDEN|INTERNAL/);
  });
});
