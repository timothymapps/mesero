import Link from 'next/link';
import { POSITION_LABELS, townName, type PostingDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { CuisineChips } from 'components/common/CuisineChips';
import { ViewDetailsButton } from 'components/common/DetailsBrowser';
import { ApplyButton } from 'components/offers/ApplyButton';
import { buttonVariants } from 'components/ui/button';
import { interactiveCardClasses } from 'components/ui/card';
import { cn } from 'lib/utils';
import { visibleImageUrl } from '../../server/uploads/urls';
import { formatMoney, formatWindow } from './format';
import { TipBadge } from './TipBadge';

/** The Apply target: the detail page when signed in, otherwise sign-in that returns to the gig. */
export function applyHref(gigId: string, signedIn: boolean): string {
  return signedIn ? `/gigs/${gigId}` : `/login?next=/gigs/${gigId}`;
}

/**
 * One gig on the board. Shows public fields only: never a street address or a phone number. Signed in, Aplicar is the
 * same ApplyButton as on /gigs/[id] (T1816); `busy` is the worker's overlap check for this gig.
 */
export function GigCard({ gig, signedIn, busy = false }: { gig: PostingDto; signedIn: boolean; busy?: boolean }) {
  const copy = esPR.gigs;
  const town = townName(gig.restaurant.townCode) ?? gig.restaurant.townCode;
  return (
    <article className={cn('flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm', interactiveCardClasses)}>
      <header className="flex items-start gap-3">
        {/* An uploaded logo is served to signed-in users only; signed-out visitors get initials (T1104). */}
        <Avatar src={visibleImageUrl(gig.restaurant.logoUrl, signedIn)} name={gig.restaurant.name} shape="square" size={48} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-lg font-semibold text-gray-900">{POSITION_LABELS[gig.positionCode]}</h2>
          <p className="text-sm text-gray-700">
            <Link href={`/r/${gig.restaurant.slug}`} className="font-medium underline">
              {gig.restaurant.name}
            </Link>
            {` · ${town}`}
          </p>
          <CuisineChips cuisineTypes={gig.restaurant.cuisineTypes} />
        </div>
      </header>
      <p className="text-sm text-gray-800">{formatWindow(gig.startAt, gig.endAt)}</p>
      <p className="text-sm text-gray-900">
        <span className="font-semibold">{`${formatMoney(gig.hourlyRateCents)}${copy.perHour}`}</span>
        {` · ${copy.estimatedPay}: ${formatMoney(gig.estimatedPayCents)}`}
      </p>
      <div>
        <TipBadge policy={gig.tipPolicy} />
      </div>
      {gig.tipNote ? (
        <p className="text-sm text-gray-700">
          {copy.tipNote}: {gig.tipNote}
        </p>
      ) : null}
      {gig.note ? (
        <p className="text-sm text-gray-700">
          {copy.note}: {gig.note}
        </p>
      ) : null}
      <div className="flex flex-wrap items-start gap-2">
        {signedIn ? (
          <ApplyButton postingId={gig.id} busy={busy} />
        ) : (
          <Link href={applyHref(gig.id, false)} className={buttonVariants()}>
            {copy.apply}
          </Link>
        )}
        {/* T1702: shown when the page wraps the list in a DetailsBrowser. */}
        <ViewDetailsButton id={gig.id} name={gig.restaurant.name} />
      </div>
    </article>
  );
}
