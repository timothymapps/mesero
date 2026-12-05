// Shift times are shown in the restaurant zone (America/Puerto_Rico, UTC-4, no DST).
import { esPR } from '@mesero/ui/i18n';
import { plainSpaces } from 'components/gigs/format';

const SHIFT_TIME = new Intl.DateTimeFormat('es-PR', {
  timeZone: 'America/Puerto_Rico',
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function shiftLabel(startAtIso: string): string {
  return esPR.ratings.shiftAt.replace('{when}', plainSpaces(SHIFT_TIME.format(new Date(startAtIso))));
}
