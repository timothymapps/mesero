// "Publicar como gig" from an open schedule shift (T1505). Pure helpers shared by the shift editor, Cubrir turnos and
// any other entry point (T1601's "Sugeridos" link, T1602's "Nadie disponible: publícalo como gig"): the route is
// /offers/<restaurantId>?shift=<shiftId>, where the owner confirms the rate and the posting is created for that shift.
import type { PostingDto, ShiftDto } from '@mesero/contracts';

/** The confirmation page for posting `shiftId` as a gig. */
export function postAsGigHref(restaurantId: string, shiftId: string): string {
  return `/offers/${encodeURIComponent(restaurantId)}?shift=${encodeURIComponent(shiftId)}`;
}

type ShiftFacts = Pick<ShiftDto, 'staffId' | 'source' | 'status' | 'startAt'>;

/** An open schedule shift that has not started: the only kind Marketplace can post as it is. */
export function canPostAsGig(shift: ShiftFacts, now: Date = new Date()): boolean {
  return (
    shift.source === 'SCHEDULE' &&
    shift.staffId === null &&
    (shift.status === 'DRAFT' || shift.status === 'PUBLISHED') &&
    Date.parse(shift.startAt) > now.getTime()
  );
}

/** A shift already posted as a gig and not booked yet (its posting is managed in Ofertas). */
export function isPostedGig(shift: Pick<ShiftDto, 'staffId' | 'source' | 'status'>): boolean {
  return shift.source === 'GIG' && shift.staffId === null && (shift.status === 'DRAFT' || shift.status === 'PUBLISHED');
}

/**
 * The rate to prefill (integer cents): the newest posting of the same position, else the newest posting at all, else
 * none (the owner types it). The owner always confirms it before anything is posted.
 */
export function suggestedRateCents(postings: readonly Pick<PostingDto, 'positionCode' | 'hourlyRateCents' | 'startAt'>[], positionCode: string): number | null {
  const newest = [...postings].sort((a, b) => b.startAt.localeCompare(a.startAt));
  return (newest.find((p) => p.positionCode === positionCode) ?? newest[0])?.hourlyRateCents ?? null;
}

/** Cents as the dollars the posting form takes ("15.00"). */
export function centsToDollarInput(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
