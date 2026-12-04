import { describe, expect, it } from 'vitest';
import { dollarsToCents, postingWindowIso, prWallClockToMs } from './time';

describe('postingWindowIso', () => {
  it('converts a Puerto Rico evening shift to UTC', () => {
    expect(postingWindowIso('2027-03-05', '18:00', '23:00')).toEqual({
      startAt: '2027-03-05T22:00:00.000Z',
      endAt: '2027-03-06T03:00:00.000Z',
    });
  });

  it('moves the end to the next day when it crosses midnight', () => {
    expect(postingWindowIso('2027-03-05', '22:00', '02:00')).toEqual({
      startAt: '2027-03-06T02:00:00.000Z',
      endAt: '2027-03-06T06:00:00.000Z',
    });
  });

  it('treats an end equal to the start as the next day', () => {
    expect(postingWindowIso('2027-03-05', '10:00', '10:00')).toEqual({
      startAt: '2027-03-05T14:00:00.000Z',
      endAt: '2027-03-06T14:00:00.000Z',
    });
  });

  it('rejects malformed or impossible dates and times', () => {
    expect(postingWindowIso('2027-02-30', '10:00', '12:00')).toBeNull();
    expect(postingWindowIso('2027-3-5', '10:00', '12:00')).toBeNull();
    expect(postingWindowIso('2027-03-05', '24:00', '12:00')).toBeNull();
    expect(postingWindowIso('2027-03-05', '10:00', '9:5')).toBeNull();
  });
});

describe('prWallClockToMs', () => {
  it('uses a constant UTC-4 offset, even in summer', () => {
    expect(new Date(prWallClockToMs('2027-07-01', '12:00')!).toISOString()).toBe('2027-07-01T16:00:00.000Z');
  });
});

describe('dollarsToCents', () => {
  it('converts dollars to whole cents', () => {
    expect(dollarsToCents('15')).toBe(1500);
    expect(dollarsToCents('15.5')).toBe(1550);
    expect(dollarsToCents(' 12.35 ')).toBe(1235);
  });

  it('rejects zero, negatives, extra decimals and text', () => {
    expect(dollarsToCents('0')).toBeNull();
    expect(dollarsToCents('-3')).toBeNull();
    expect(dollarsToCents('1.005')).toBeNull();
    expect(dollarsToCents('diez')).toBeNull();
    expect(dollarsToCents('')).toBeNull();
  });
});
