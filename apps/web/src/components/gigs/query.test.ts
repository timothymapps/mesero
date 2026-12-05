// T608: board filters. Invalid values are cleared and ignored; the date is a Puerto Rico day (04:00Z to 04:00Z).
import { describe, expect, it } from 'vitest';
import { dollarsToCents, parseGigFilters, puertoRicoDayRange } from './query';

describe('parseGigFilters', () => {
  it('turns set filters into the Marketplace query', () => {
    const parsed = parseGigFilters({
      town: 'SAN_JUAN',
      position: 'SERVER',
      date: '2027-03-05',
      minRate: '15.50',
      tips: 'NONE',
      cuisine: 'CRIOLLA',
    });
    expect(parsed.query).toEqual({
      townCode: 'SAN_JUAN',
      positionCode: 'SERVER',
      from: '2027-03-05T04:00:00.000Z',
      to: '2027-03-06T04:00:00.000Z',
      minRateCents: 1550,
      cuisineType: 'CRIOLLA',
    });
    expect(parsed.tipPolicy).toBe('NONE');
    expect(parsed.values).toEqual({ town: 'SAN_JUAN', position: 'SERVER', date: '2027-03-05', minRate: '15.50', tips: 'NONE', cuisine: 'CRIOLLA' });
  });

  it('ignores and clears invalid values', () => {
    const parsed = parseGigFilters({
      town: 'NOPE',
      position: 'PIRATE',
      date: '2027-02-30',
      minRate: '-3',
      tips: 'ALL',
      cuisine: 'PIZZA',
    });
    expect(parsed.query).toEqual({});
    expect(parsed.tipPolicy).toBeUndefined();
    expect(parsed.values).toEqual({ town: '', position: '', date: '', minRate: '', tips: '', cuisine: '' });
  });

  it('takes the first value of a repeated param and trims it', () => {
    const parsed = parseGigFilters({ position: [' COOK ', 'SERVER'] });
    expect(parsed.query).toEqual({ positionCode: 'COOK' });
  });
});

describe('puertoRicoDayRange', () => {
  it('spans one Puerto Rico day', () => {
    expect(puertoRicoDayRange('2027-12-31')).toEqual({ from: '2027-12-31T04:00:00.000Z', to: '2028-01-01T04:00:00.000Z' });
  });

  it('rejects non-days', () => {
    expect(puertoRicoDayRange('2027-13-01')).toBeUndefined();
    expect(puertoRicoDayRange('5/3/2027')).toBeUndefined();
  });
});

describe('dollarsToCents', () => {
  it('converts plain dollar amounts only', () => {
    expect(dollarsToCents('15')).toBe(1500);
    expect(dollarsToCents('15.5')).toBe(1550);
    expect(dollarsToCents('15.50')).toBe(1550);
    expect(dollarsToCents('15.505')).toBeUndefined();
    expect(dollarsToCents('1e3')).toBeUndefined();
  });
});
