import type { PillStatus } from 'components/common/StatusPill';
import { formatTime, formatWindow } from 'components/gigs/format';

// Illustrative data for the "Vista de ejemplo" panels on the homepage (T1201). Fictitious people, times and rate;
// nothing here is read from or sent to a service. Times are fixed instants shown in Puerto Rico time.

const PR_ZONE = 'America/Puerto_Rico';
const WEEKDAY = new Intl.DateTimeFormat('es-PR', { timeZone: PR_ZONE, weekday: 'short' });

// Friday to Sunday of one sample week (noon in Puerto Rico, UTC-4).
const DAYS = ['2027-03-05T16:00:00Z', '2027-03-06T16:00:00Z', '2027-03-07T16:00:00Z'] as const;

export const sampleDays: string[] = DAYS.map((iso) => {
  const label = WEEKDAY.format(new Date(iso)).replace('.', '');
  return label.charAt(0).toUpperCase() + label.slice(1);
});

export type SampleShift = { time: string; status: PillStatus } | null;
export type SampleRow = { name: string | null; position: 'SERVER' | 'BUSSER' | null; shifts: SampleShift[] };

const at = (iso: string) => formatTime(iso);

/** Rows of the sample week: two people and the open ("Sin asignar") row; `name: null` is the open row. */
export const sampleWeek: SampleRow[] = [
  {
    name: 'Ana R.',
    position: 'SERVER',
    shifts: [
      { time: at('2027-03-05T21:00:00Z'), status: 'confirmed' },
      { time: at('2027-03-06T21:00:00Z'), status: 'confirmed' },
      null,
    ],
  },
  {
    name: 'Luis M.',
    position: 'BUSSER',
    shifts: [
      { time: at('2027-03-05T20:00:00Z'), status: 'confirmed' },
      { time: at('2027-03-06T20:00:00Z'), status: 'pending' },
      { time: at('2027-03-07T15:00:00Z'), status: 'confirmed' },
    ],
  },
  {
    name: null,
    position: null,
    shifts: [null, { time: at('2027-03-06T21:00:00Z'), status: 'open' }, { time: at('2027-03-07T15:00:00Z'), status: 'open' }],
  },
];

/** The sample open shift a worker would see before accepting: rate per hour and tip policy, nothing promised. */
export const sampleGig = {
  position: 'SERVER',
  townCode: 'SAN_JUAN',
  window: formatWindow('2027-03-06T21:00:00Z', '2027-03-07T03:00:00Z'),
  hourlyRateCents: 1500,
  tipPolicy: 'POOLED',
} as const;
