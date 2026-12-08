import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { esPR } from '@mesero/ui/i18n';
import { DetailsBrowser } from 'components/common/DetailsBrowser';
import { gigApplyAction, gigDetailEntry } from 'components/gigs/details';
import { GigCard } from 'components/gigs/GigCard';
import { GigFilters } from 'components/gigs/GigFilters';
import { parseGigFilters, type GigSearchParams } from 'components/gigs/query';
import { getSession } from 'lib/session';
import { busyGigIds } from 'server/clients/gig-busy';
import { listGigs, visitorIpOf } from '../../../server/clients/gigs';

// Indexable on purpose: no robots noindex here.
export const metadata: Metadata = {
  title: esPR.gigs.boardTitle,
  description: esPR.gigs.boardDescription,
};

type GigsPageProps = { searchParams: Promise<GigSearchParams> };

export default async function GigsPage({ searchParams }: GigsPageProps) {
  const parsed = parseGigFilters(await searchParams);
  const h = await headers();
  const clientIp = visitorIpOf(h);
  const [result, user] = await Promise.all([listGigs(parsed.query, { clientIp }), getSession()]);
  const copy = esPR.gigs;

  let body;
  if (!result.ok) {
    body = (
      <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {copy.errors[result.code]}
      </p>
    );
  } else {
    const gigs = parsed.tipPolicy ? result.data.filter((gig) => gig.tipPolicy === parsed.tipPolicy) : result.data;
    // T1816: the signed-in worker's overlaps, computed once for this load; the card and the sheet both use it.
    const busy = user ? await busyGigIds(user.id, gigs.map((gig) => gig.id)) : new Set<string>();
    body =
      gigs.length === 0 ? (
        <p className="text-sm text-gray-700">{copy.empty}</p>
      ) : (
        // T1702: "Ver detalles" browses the board; upload URLs are dropped for signed-out visitors (gigDetailEntry).
        <DetailsBrowser entries={gigs.map((gig) => gigDetailEntry(gig, Boolean(user), gigApplyAction(gig, Boolean(user), busy.has(gig.id))))}>
          <ul className="grid gap-4 sm:grid-cols-2">
            {gigs.map((gig) => (
              <li key={gig.id}>
                <GigCard gig={gig} signedIn={Boolean(user)} busy={busy.has(gig.id)} />
              </li>
            ))}
          </ul>
        </DetailsBrowser>
      );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-gray-900">{copy.boardTitle}</h1>
        <p className="text-sm text-gray-700">{copy.boardDescription}</p>
        <p className="text-sm text-gray-700">{copy.tipsOutsideApp}</p>
      </header>
      <GigFilters action="/gigs" values={parsed.values} />
      {body}
    </div>
  );
}
