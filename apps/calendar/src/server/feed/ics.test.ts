import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import { buildFeedIcs, FEED_MAX_EVENTS, type FeedShift } from './ics';

const NOW = new Date('2027-03-01T12:00:00Z');
const shift = (over: Partial<FeedShift> = {}): FeedShift => ({
  sourceId: '00000000-0000-4000-8000-0000000000f1',
  startAt: new Date('2027-03-02T14:00:00Z'),
  endAt: new Date('2027-03-02T22:00:00Z'),
  restaurantId: null,
  ...over,
});

function events(ics: string) {
  const cal = new ICAL.Component(ICAL.parse(ics));
  return cal.getAllSubcomponents('vevent');
}

function firstEvent(ics: string): ICAL.Component {
  const [ev] = events(ics);
  if (!ev) throw new Error('no VEVENT in feed');
  return ev;
}

describe('buildFeedIcs', () => {
  it('writes the calendar header with CRLF line endings', () => {
    const ics = buildFeedIcs([], new Map(), NOW);
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    for (const line of ['VERSION:2.0', 'PRODID:-//Mesero//Turnos//ES', 'X-WR-CALNAME:Mis turnos', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']) {
      expect(ics).toContain(`\r\n${line}\r\n`);
    }
    expect(ics.split('\n').every((l) => l === '' || l.endsWith('\r'))).toBe(true);
  });

  it('emits UTC times and the stable UID, and names the restaurant when known', () => {
    const ics = buildFeedIcs([shift({ restaurantId: 'r1' })], new Map([['r1', 'Café, Bar; y "Más" \\ 1']]), NOW);
    expect(ics).toContain('DTSTART:20270302T140000Z');
    expect(ics).toContain('DTEND:20270302T220000Z');
    expect(ics).toContain('DTSTAMP:20270301T120000Z');
    const ev = firstEvent(ics);
    expect(ev.getFirstPropertyValue('uid')).toBe('00000000-0000-4000-8000-0000000000f1@mesero');
    expect(ev.getFirstPropertyValue('summary')).toBe('Turno — Café, Bar; y "Más" \\ 1');
    expect((ev.getFirstPropertyValue('dtstart') as ICAL.Time).toJSDate().toISOString()).toBe('2027-03-02T14:00:00.000Z');
  });

  it('falls back to "Turno" when the restaurant name is unknown', () => {
    const ics = buildFeedIcs([shift({ restaurantId: 'missing' })], new Map(), NOW);
    expect(firstEvent(ics).getFirstPropertyValue('summary')).toBe('Turno');
  });

  it('emits only UID, DTSTAMP, DTSTART, DTEND and SUMMARY per event', () => {
    const ics = buildFeedIcs([shift({ restaurantId: 'r1' })], new Map([['r1', 'A']]), NOW);
    const names = firstEvent(ics).getAllProperties().map((p) => p.name).sort();
    expect(names).toEqual(['dtend', 'dtstamp', 'dtstart', 'summary', 'uid']);
  });

  it('folds long lines at 75 octets', () => {
    const long = 'N'.repeat(300);
    const ics = buildFeedIcs([shift({ restaurantId: 'r1' })], new Map([['r1', long]]), NOW);
    // ical.js puts one folding space in front of each continuation line; the content after it is <= 75 octets.
    for (const line of ics.split('\r\n')) {
      const content = line.startsWith(' ') ? line.slice(1) : line;
      expect(Buffer.byteLength(content, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(firstEvent(ics).getFirstPropertyValue('summary')).toBe(`Turno — ${long}`);
  });

  it('caps the feed at FEED_MAX_EVENTS events', () => {
    const many = Array.from({ length: FEED_MAX_EVENTS + 5 }, (_, i) =>
      shift({ sourceId: `s${i}`, startAt: new Date(Date.UTC(2027, 0, 1) + i * 3600_000), endAt: new Date(Date.UTC(2027, 0, 1) + (i + 1) * 3600_000) }),
    );
    expect(events(buildFeedIcs(many, new Map(), NOW))).toHaveLength(FEED_MAX_EVENTS);
  });
});
