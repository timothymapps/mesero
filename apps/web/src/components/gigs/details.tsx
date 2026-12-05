// "Ver detalles" entries for gigs (T1702): the gig board, the gig detail page and Trabajos para ti. The restaurant's
// logo, photos of the place and menu go through visibleImageUrl(s): a signed-out visitor is never handed an upload
// URL (T1104/T1701). Decisions stay the existing ones: ApplyButton when signed in, the sign-in link otherwise.
import type { ReactNode } from 'react';
import Link from 'next/link';
import { POSITION_LABELS, type PostingDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import type { DetailEntry } from 'components/common/DetailsBrowser';
import { RestaurantDetails } from 'components/common/ProfileDetails';
import { ApplyButton } from 'components/offers/ApplyButton';
import { buttonVariants } from 'components/ui/button';
import { visibleImageUrl, visibleImageUrls } from '../../server/uploads/urls';
import { formatMoney, formatWindow } from './format';

/** The posting's restaurant with only the images this viewer may receive. */
export function visibleGigRestaurant(restaurant: PostingDto['restaurant'], signedIn: boolean): PostingDto['restaurant'] {
  return {
    ...restaurant,
    logoUrl: visibleImageUrl(restaurant.logoUrl, signedIn),
    placePhotoUrls: visibleImageUrls(restaurant.placePhotoUrls, signedIn),
    menuUrl: visibleImageUrl(restaurant.menuUrl, signedIn),
  };
}

function GigFacts({ gig }: { gig: PostingDto }) {
  const copy = esPR.gigs;
  return (
    <section className="flex flex-col gap-1 rounded-control bg-muted p-3 text-sm text-foreground">
      <h3 className="font-semibold">{POSITION_LABELS[gig.positionCode]}</h3>
      <p>{formatWindow(gig.startAt, gig.endAt)}</p>
      <p>
        <span className="font-semibold">{`${formatMoney(gig.hourlyRateCents)}${copy.perHour}`}</span>
        {` · ${copy.estimatedPay}: ${formatMoney(gig.estimatedPayCents)}`}
      </p>
      {gig.note ? <p>{`${copy.note}: ${gig.note}`}</p> : null}
    </section>
  );
}

/**
 * Aplicar as the card offers it: the real button when signed in, sign-in that returns to the gig otherwise. `busy`:
 * the signed-in worker already has a shift or booking in this window (T1501), so the button is disabled with the note.
 */
export function gigApplyAction(gig: PostingDto, signedIn: boolean, busy = false): ReactNode {
  if (signedIn) return <ApplyButton postingId={gig.id} busy={busy} />;
  return (
    <Link href={`/login?next=/gigs/${gig.id}`} className={buttonVariants()}>
      {esPR.gigs.apply}
    </Link>
  );
}

/** One gig for the sheet. `actions` defaults to Aplicar. */
export function gigDetailEntry(gig: PostingDto, signedIn: boolean, actions: ReactNode = gigApplyAction(gig, signedIn)): DetailEntry {
  const r = visibleGigRestaurant(gig.restaurant, signedIn);
  return {
    id: gig.id,
    title: `${POSITION_LABELS[gig.positionCode]} · ${r.name}`,
    content: (
      <RestaurantDetails
        name={r.name}
        townCode={r.townCode}
        logoUrl={r.logoUrl}
        placePhotoUrls={r.placePhotoUrls}
        menuUrl={r.menuUrl}
        ratingAvg={r.ratingAvg}
        cuisineTypes={r.cuisineTypes}
        description={r.description}
        tipPolicy={gig.tipPolicy}
        tipNote={gig.tipNote}
        extra={<GigFacts gig={gig} />}
      />
    ),
    actions,
  };
}
