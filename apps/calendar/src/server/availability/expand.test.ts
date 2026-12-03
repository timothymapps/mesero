// Pure expansion of availability rules (no database). Expected instants are computed by hand:
// America/Puerto_Rico is UTC-4 all year; America/New_York is UTC-5 until DST starts on 2027-03-14 at 02:00 local
// (07:00Z), then UTC-4.
import { describe, expect, it } from 'vitest';
import { expandRules, mergeIntervals, subtractIntervals, type Rule } from './expand';

const PR = 'America/Puerto_Rico';
const NY = 'America/New_York';
const at = (iso: string) => new Date(iso);
const ms = (iso: string) => Date.parse(iso);
const win = (s: string, e: string) => ({ start: ms(s), end: ms(e) });

describe('expandRules', () => {
  it('a WEEKLY window across the week boundary merges into one 4-hour window', () => {
    // Sunday 22:00-24:00 PR and Monday 00:00-02:00 PR are touching windows: 2027-03-08 02:00Z-04:00Z and 04:00Z-06:00Z.
    const rules: Rule[] = [
      { kind: 'WEEKLY', weekday: 6, startMinute: 22 * 60, endMinute: 1440, timezone: PR },
      { kind: 'WEEKLY', weekday: 0, startMinute: 0, endMinute: 120, timezone: PR },
    ];
    const out = expandRules(rules, { from: at('2027-03-07T00:00:00Z'), to: at('2027-03-09T00:00:00Z') });
    expect(out).toEqual([win('2027-03-08T02:00:00Z', '2027-03-08T06:00:00Z')]);
  });

  it('a New York weekly rule keeps local 09:00-17:00 across the DST change on 2027-03-14', () => {
    const rules: Rule[] = [{ kind: 'WEEKLY', weekday: 6, startMinute: 9 * 60, endMinute: 17 * 60, timezone: NY }];
    const out = expandRules(rules, { from: at('2027-03-06T00:00:00Z'), to: at('2027-03-22T00:00:00Z') });
    expect(out).toEqual([
      win('2027-03-07T14:00:00Z', '2027-03-07T22:00:00Z'), // EST, UTC-5
      win('2027-03-14T13:00:00Z', '2027-03-14T21:00:00Z'), // EDT, UTC-4
      win('2027-03-21T13:00:00Z', '2027-03-21T21:00:00Z'), // EDT
    ]);
  });

  it('a New York window that spans the spring-forward gap is two real hours long', () => {
    // Local 01:00 is EST (06:00Z); local 04:00 is EDT (08:00Z). Local 02:00-03:00 does not exist.
    const rules: Rule[] = [{ kind: 'WEEKLY', weekday: 6, startMinute: 60, endMinute: 240, timezone: NY }];
    const out = expandRules(rules, { from: at('2027-03-14T00:00:00Z'), to: at('2027-03-15T00:00:00Z') });
    expect(out).toEqual([win('2027-03-14T06:00:00Z', '2027-03-14T08:00:00Z')]);
  });

  it('endMinute 1440 runs to the next local midnight', () => {
    // Monday 2027-03-08, 20:00-24:00 PR = 2027-03-09T00:00Z-04:00Z.
    const rules: Rule[] = [{ kind: 'WEEKLY', weekday: 0, startMinute: 20 * 60, endMinute: 1440, timezone: PR }];
    const out = expandRules(rules, { from: at('2027-03-08T00:00:00Z'), to: at('2027-03-10T00:00:00Z') });
    expect(out).toEqual([win('2027-03-09T00:00:00Z', '2027-03-09T04:00:00Z')]);
  });

  it('a ONE_OFF window is clipped to the range and dropped outside it', () => {
    const rules: Rule[] = [
      { kind: 'ONE_OFF', startAt: at('2027-03-01T10:00:00Z'), endAt: at('2027-03-01T14:00:00Z') },
      { kind: 'ONE_OFF', startAt: at('2027-03-05T10:00:00Z'), endAt: at('2027-03-05T14:00:00Z') },
    ];
    const out = expandRules(rules, { from: at('2027-03-01T12:00:00Z'), to: at('2027-03-01T13:00:00Z') });
    expect(out).toEqual([win('2027-03-01T12:00:00Z', '2027-03-01T13:00:00Z')]);
  });

  it('overlapping and touching rules merge into one sorted window', () => {
    const rules: Rule[] = [
      { kind: 'ONE_OFF', startAt: at('2027-03-01T14:00:00Z'), endAt: at('2027-03-01T15:00:00Z') },
      { kind: 'ONE_OFF', startAt: at('2027-03-01T10:00:00Z'), endAt: at('2027-03-01T12:00:00Z') },
      { kind: 'ONE_OFF', startAt: at('2027-03-01T11:00:00Z'), endAt: at('2027-03-01T14:00:00Z') },
      { kind: 'ONE_OFF', startAt: at('2027-03-01T16:00:00Z'), endAt: at('2027-03-01T17:00:00Z') },
    ];
    const out = expandRules(rules, { from: at('2027-03-01T00:00:00Z'), to: at('2027-03-02T00:00:00Z') });
    expect(out).toEqual([win('2027-03-01T10:00:00Z', '2027-03-01T15:00:00Z'), win('2027-03-01T16:00:00Z', '2027-03-01T17:00:00Z')]);
  });
});

describe('mergeIntervals and subtractIntervals', () => {
  it('merges touching and overlapping intervals', () => {
    expect(mergeIntervals([win('2027-01-01T05:00Z', '2027-01-01T06:00Z'), win('2027-01-01T04:00Z', '2027-01-01T05:00Z'), win('2027-01-01T03:00Z', '2027-01-01T04:30Z')])).toEqual([
      win('2027-01-01T03:00Z', '2027-01-01T06:00Z'),
    ]);
  });

  it('subtracts busy intervals and keeps the half-open edges', () => {
    const base = [win('2027-03-01T10:00:00Z', '2027-03-01T15:00:00Z')];
    const busy = [win('2027-03-01T11:00:00Z', '2027-03-01T12:00:00Z'), win('2027-03-01T14:00:00Z', '2027-03-01T16:00:00Z')];
    expect(subtractIntervals(base, busy)).toEqual([
      win('2027-03-01T10:00:00Z', '2027-03-01T11:00:00Z'),
      win('2027-03-01T12:00:00Z', '2027-03-01T14:00:00Z'),
    ]);
    // Touching busy time removes nothing.
    expect(subtractIntervals(base, [win('2027-03-01T15:00:00Z', '2027-03-01T16:00:00Z')])).toEqual(base);
  });
});
