import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { POSITION_LABELS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { DetailsBrowser } from 'components/common/DetailsBrowser';
import { gigApplyAction, gigDetailEntry } from 'components/gigs/details';
import { GigCard } from 'components/gigs/GigCard';
import { ApplyButton } from 'components/offers/ApplyButton';
import { getSession } from 'lib/session';
import { marketplace, workerContext } from 'server/clients';
import { getGig, visitorIpOf } from '../../../../server/clients/gigs';

type GigPageProps = { params: Promise<{ id: string }> };

// One lookup per request, shared by generateMetadata and the page.
const loadGig = cache(async (id: string) => {
  const h = await headers();
  return getGig(id, { clientIp: visitorIpOf(h) });
});

/** Calendar says the signed-in worker is busy in this gig's window (T1501). Unknown → not busy; apply still checks. */
async function busyForGig(userId: string, gigId: string): Promise<boolean> {
  try {
    return (await marketplace().applyCheck(workerContext(userId), gigId)).busy;
  } catch {
    return false;
  }
}

export async function generateMetadata({ params }: GigPageProps): Promise<Metadata> {
  const { id } = await params;
  const res = await loadGig(id);
  if (!res.ok) return { title: esPR.gigs.boardTitle, robots: { index: false } };
  const gig = res.data;
  const position = POSITION_LABELS[gig.positionCode];
  return {
    title: `${position} en ${gig.restaurant.name}`,
    description: esPR.gigs.detailDescription.replace('{restaurant}', gig.restaurant.name).replace('{position}', position),
  };
}

export default async function GigPage({ params }: GigPageProps) {
  const { id } = await params;
  const [res, user] = await Promise.all([loadGig(id), getSession()]);
  const copy = esPR.gigs;

  if (!res.ok) {
    // An id Marketplace does not recognize is a missing page for the visitor.
    if (res.code === 'NOT_FOUND' || res.code === 'VALIDATION') notFound();
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8">
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {copy.errors[res.code]}
        </p>
        <Link href="/gigs" className="text-sm underline">
          {copy.back}
        </Link>
      </main>
    );
  }

  const busy = user ? await busyForGig(user.id, res.data.id) : false;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      <Link href="/gigs" className="text-sm underline">
        {copy.back}
      </Link>
      <DetailsBrowser entries={[gigDetailEntry(res.data, Boolean(user), gigApplyAction(res.data, Boolean(user), busy))]}>
        <GigCard gig={res.data} signedIn={Boolean(user)} applySlot={user ? <ApplyButton postingId={res.data.id} busy={busy} /> : undefined} />
      </DetailsBrowser>
      <p className="text-sm text-gray-700">{copy.tipsOutsideApp}</p>
    </main>
  );
}
