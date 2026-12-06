// Booked gigs in Mis turnos (T1505): next to the membership shifts, each with a "Gig" badge, the restaurant's name and
// "Cómo llegar" when revealLocation allowed it. Presentational: the page loads the rows (server/me/gig-shifts).
import { POSITION_LABELS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { HowToGetThere } from 'components/location/HowToGetThere';
import { formatPrDateTime } from 'components/me/time';
import type { GigShiftRow } from '../../server/me/gig-shifts';

const T = esPR.myGigs;

export function GigShiftList({ gigs, failed }: { gigs: readonly GigShiftRow[]; failed: boolean }) {
  if (!failed && gigs.length === 0) return null;
  return (
    <section aria-labelledby="my-gigs-title" className="flex flex-col gap-2">
      <h2 id="my-gigs-title" className="text-base font-semibold text-gray-900">
        {T.title}
      </h2>
      {failed ? (
        <p role="alert" className="text-sm text-red-700">
          {T.loadError}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {gigs.map((g) => (
            <li key={g.matchId} className="flex flex-col gap-2 rounded-md border border-gray-200 bg-white px-4 py-3 text-sm">
              <div>
                <span className="mr-3 rounded-full border border-gray-400 px-2 py-0.5 text-xs font-semibold text-gray-800">{T.badge}</span>
                <span className="font-medium text-gray-900">{formatPrDateTime(g.startAt)}</span>
                <span className="text-gray-600"> – {formatPrDateTime(g.endAt)}</span>
                {g.positionCode ? <span className="ml-3 text-gray-700">{POSITION_LABELS[g.positionCode]}</span> : null}
                <span className="ml-3 font-medium text-gray-900">{g.restaurantName}</span>
              </div>
              {g.location ? <HowToGetThere location={g.location} /> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
