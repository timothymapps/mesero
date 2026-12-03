import ICAL from 'ical.js';

/** Calendar window around `now`, in days. */
export const FEED_WINDOW_PAST_DAYS = 30;
export const FEED_WINDOW_FUTURE_DAYS = 180;
/** Upper bound on events per feed. */
export const FEED_MAX_EVENTS = 1000;

export interface FeedShift {
  sourceId: string;
  startAt: Date;
  endAt: Date;
  restaurantId: string | null;
}

/**
 * Builds the worker's VCALENDAR. Only the fields in the card are emitted (UID, DTSTAMP, DTSTART, DTEND,
 * SUMMARY): no pay, address, co-workers, description or location. ical.js handles text escaping and line folding.
 */
export function buildFeedIcs(shifts: FeedShift[], restaurantNames: ReadonlyMap<string, string>, now: Date): string {
  const cal = new ICAL.Component('vcalendar');
  cal.updatePropertyWithValue('version', '2.0');
  cal.updatePropertyWithValue('prodid', '-//Mesero//Turnos//ES');
  cal.updatePropertyWithValue('x-wr-calname', 'Mis turnos');
  cal.updatePropertyWithValue('calscale', 'GREGORIAN');
  cal.updatePropertyWithValue('method', 'PUBLISH');

  const dtstamp = ICAL.Time.fromJSDate(now, true);
  for (const s of shifts.slice(0, FEED_MAX_EVENTS)) {
    const name = s.restaurantId ? restaurantNames.get(s.restaurantId) : undefined;
    const event = new ICAL.Component('vevent');
    event.addPropertyWithValue('uid', `${s.sourceId}@mesero`);
    event.addPropertyWithValue('dtstamp', dtstamp);
    event.addPropertyWithValue('dtstart', ICAL.Time.fromJSDate(s.startAt, true));
    event.addPropertyWithValue('dtend', ICAL.Time.fromJSDate(s.endAt, true));
    event.addPropertyWithValue('summary', name ? `Turno — ${name}` : 'Turno');
    cal.addSubcomponent(event);
  }
  // ical.js omits the CRLF after END:VCALENDAR; RFC 5545 requires every content line to end with one.
  return `${cal.toString()}\r\n`;
}
