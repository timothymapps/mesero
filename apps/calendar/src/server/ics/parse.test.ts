import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CalendarError } from '../errors';
import { MAX_STEPS, parseBusy, type BusyInterval } from './parse';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

/** Fixed clock; window = [2027-02-22T12:00Z, 2027-05-30T12:00Z] (7 past days, 90 future days). */
const NOW = new Date('2027-03-01T12:00:00Z');
const OPTS = { now: NOW, pastDays: 7, futureDays: 90, maxOccurrences: 5000 };

const iv = (start: string, end: string): BusyInterval => ({ start: new Date(start), end: new Date(end) });
const ranges = (list: BusyInterval[]) => list.map((b) => [b.start.toISOString(), b.end.toISOString()]);

describe('parseBusy (pure)', () => {
  it('google export: TZID via VTIMEZONE (EST and EDT), DURATION, zero-length skipped, out-of-window dropped, overlaps and touching merged', () => {
    expect(parseBusy(fixture('google.ics'), OPTS)).toEqual([
      iv('2027-03-02T15:00:00Z', '2027-03-02T17:30:00Z'),
      iv('2027-03-15T13:00:00Z', '2027-03-15T14:00:00Z'),
      iv('2027-03-16T18:00:00Z', '2027-03-16T18:45:00Z'),
    ]);
  });

  it('apple export: TZID America/Puerto_Rico and floating times are both read as UTC-4; VALARM and X-APPLE props ignored', () => {
    expect(parseBusy(fixture('apple.ics'), OPTS)).toEqual([
      iv('2027-03-04T12:30:00Z', '2027-03-04T13:30:00Z'),
      iv('2027-03-05T12:00:00Z', '2027-03-05T12:30:00Z'),
    ]);
  });

  it('weekly RRULE with EXDATE and a RECURRENCE-ID override that moves one instance (27 kept occurrences, hand-listed)', () => {
    const busy = parseBusy(fixture('weekly.ics'), OPTS);
    expect(ranges(busy)).toEqual([
      ['2027-02-22T13:00:00.000Z', '2027-02-22T14:00:00.000Z'],
      ['2027-02-24T13:00:00.000Z', '2027-02-24T14:00:00.000Z'],
      ['2027-03-01T13:00:00.000Z', '2027-03-01T14:00:00.000Z'],
      ['2027-03-03T13:00:00.000Z', '2027-03-03T14:00:00.000Z'],
      ['2027-03-11T18:00:00.000Z', '2027-03-11T19:00:00.000Z'],
      ['2027-03-15T13:00:00.000Z', '2027-03-15T14:00:00.000Z'],
      ['2027-03-17T13:00:00.000Z', '2027-03-17T14:00:00.000Z'],
      ['2027-03-22T13:00:00.000Z', '2027-03-22T14:00:00.000Z'],
      ['2027-03-24T13:00:00.000Z', '2027-03-24T14:00:00.000Z'],
      ['2027-03-29T13:00:00.000Z', '2027-03-29T14:00:00.000Z'],
      ['2027-03-31T13:00:00.000Z', '2027-03-31T14:00:00.000Z'],
      ['2027-04-05T13:00:00.000Z', '2027-04-05T14:00:00.000Z'],
      ['2027-04-07T13:00:00.000Z', '2027-04-07T14:00:00.000Z'],
      ['2027-04-12T13:00:00.000Z', '2027-04-12T14:00:00.000Z'],
      ['2027-04-14T13:00:00.000Z', '2027-04-14T14:00:00.000Z'],
      ['2027-04-19T13:00:00.000Z', '2027-04-19T14:00:00.000Z'],
      ['2027-04-21T13:00:00.000Z', '2027-04-21T14:00:00.000Z'],
      ['2027-04-26T13:00:00.000Z', '2027-04-26T14:00:00.000Z'],
      ['2027-04-28T13:00:00.000Z', '2027-04-28T14:00:00.000Z'],
      ['2027-05-03T13:00:00.000Z', '2027-05-03T14:00:00.000Z'],
      ['2027-05-05T13:00:00.000Z', '2027-05-05T14:00:00.000Z'],
      ['2027-05-10T13:00:00.000Z', '2027-05-10T14:00:00.000Z'],
      ['2027-05-12T13:00:00.000Z', '2027-05-12T14:00:00.000Z'],
      ['2027-05-17T13:00:00.000Z', '2027-05-17T14:00:00.000Z'],
      ['2027-05-19T13:00:00.000Z', '2027-05-19T14:00:00.000Z'],
      ['2027-05-24T13:00:00.000Z', '2027-05-24T14:00:00.000Z'],
      ['2027-05-26T13:00:00.000Z', '2027-05-26T14:00:00.000Z'],
    ]);
    // Mon 2027-03-08 is an EXDATE; Wed 2027-03-10 is moved to Thu 2027-03-11 14:00-15:00 AST (18:00Z).
    expect(busy).toHaveLength(27);
  });

  it('all-day events: DATE is local midnight in Puerto Rico; DTEND exclusive; missing DTEND is one day; adjacent days merge', () => {
    expect(ranges(parseBusy(fixture('allday.ics'), OPTS))).toEqual([
      ['2027-03-15T04:00:00.000Z', '2027-03-17T04:00:00.000Z'],
      ['2027-03-18T04:00:00.000Z', '2027-03-20T04:00:00.000Z'],
      ['2027-04-01T04:00:00.000Z', '2027-04-03T04:00:00.000Z'],
    ]);
  });

  it('CANCELLED and TRANSPARENT events store nothing', () => {
    expect(parseBusy(fixture('cancelled.ics'), OPTS)).toEqual([]);
  });

  it('same wall-clock 09:00 in three zones gives three different UTC instants (hand-computed)', () => {
    expect(ranges(parseBusy(fixture('tz-shifted.ics'), OPTS))).toEqual([
      ['2027-04-01T00:00:00.000Z', '2027-04-01T01:00:00.000Z'], // Asia/Tokyo UTC+9
      ['2027-04-01T07:00:00.000Z', '2027-04-01T08:00:00.000Z'], // Europe/Madrid CEST UTC+2
      ['2027-04-01T13:00:00.000Z', '2027-04-01T14:00:00.000Z'], // America/Puerto_Rico UTC-4
    ]);
  });

  it('private text (SUMMARY, URL, ATTACH, ATTENDEE) is never part of the result', () => {
    const busy = parseBusy(fixture('secret.ics'), OPTS);
    expect(busy).toEqual([iv('2027-03-05T10:00:00Z', '2027-03-05T11:00:00Z')]);
    expect(JSON.stringify(busy)).not.toContain('Cita');
  });

  it('clips to the window at both edges and drops events entirely outside it', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:a',
      'DTSTART:20270220T100000Z',
      'DTEND:20270222T180000Z',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:b',
      'DTSTART:20270530T100000Z',
      'DTEND:20270602T000000Z',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:c',
      'DTSTART:20270201T100000Z',
      'DTEND:20270201T110000Z',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    expect(ranges(parseBusy(text, OPTS))).toEqual([
      ['2027-02-22T12:00:00.000Z', '2027-02-22T18:00:00.000Z'],
      ['2027-05-30T10:00:00.000Z', '2027-05-30T12:00:00.000Z'],
    ]);
  });

  it('the occurrence cap is inclusive: 27 kept occurrences pass at 27 and fail at 26', () => {
    expect(parseBusy(fixture('weekly.ics'), { ...OPTS, maxOccurrences: 27 })).toHaveLength(27);
    expect(() => parseBusy(fixture('weekly.ics'), { ...OPTS, maxOccurrences: 26 })).toThrow(CalendarError);
  });

  it('an empty calendar yields no busy time', () => {
    expect(parseBusy('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n', OPTS)).toEqual([]);
  });

  it('a TZID without a VTIMEZONE in the file is rejected rather than read as floating time', () => {
    const text = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nDTSTART;TZID=Mars/Olympus:20270302T100000\nDTEND;TZID=Mars/Olympus:20270302T110000\nEND:VEVENT\nEND:VCALENDAR\n';
    expect(() => parseBusy(text, OPTS)).toThrow(CalendarError);
  });

  it('garbage, empty input and non-calendar components are 422 UNPROCESSABLE', () => {
    for (const bad of ['not a calendar', '', 'BEGIN:VCARD\nVERSION:3.0\nEND:VCARD\n']) {
      expect(() => parseBusy(bad, OPTS)).toThrow(CalendarError);
    }
    try {
      parseBusy('not a calendar', OPTS);
    } catch (e) {
      expect((e as CalendarError).status).toBe(422);
    }
  });

  it('a VEVENT without DTSTART contributes nothing', () => {
    expect(parseBusy('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nEND:VEVENT\nEND:VCALENDAR\n', OPTS)).toEqual([]);
  });

  it('a FREQ=MINUTELY rule with no end is refused by the occurrence cap', () => {
    expect(() => parseBusy(fixture('bomb.ics'), OPTS)).toThrow(CalendarError);
  });

  it('a FREQ=SECONDLY rule from 1970 is refused by the step cap quickly', () => {
    const start = Date.now();
    let err: unknown;
    try {
      parseBusy(fixture('secondly.ics'), OPTS);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(CalendarError);
    expect(Date.now() - start).toBeLessThan(5_000);
    expect(MAX_STEPS).toBe(50_000);
  }, 10_000);
});
