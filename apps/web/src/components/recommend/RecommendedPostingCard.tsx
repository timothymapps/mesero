import Link from 'next/link';
import { POSITION_LABELS, townName } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { CuisineChips } from 'components/common/CuisineChips';
import { ViewDetailsButton } from 'components/common/DetailsBrowser';
import { buttonVariants } from 'components/ui/button';
import { interactiveCardClasses } from 'components/ui/card';
import { cn } from 'lib/utils';
import { formatMoney, formatWindow } from 'components/gigs/format';
import { TipBadge } from 'components/gigs/TipBadge';
import { MISMATCH, type MismatchPrefs } from './mismatches';
import { PreferenceMismatches } from './PreferenceMismatches';
import { ReasonChips } from './ReasonChips';
import type { RankedPostingDto } from './types';

/**
 * An open posting ranked for the signed-in worker. Links to the public gig detail page. A gig outside the worker's
 * preferences carries the "Fuera de tus preferencias" note (T1306); `prefs` is the worker's own profile, for the
 * numbers in it (null: short labels only).
 */
export function RecommendedPostingCard({ posting, prefs = null }: { posting: RankedPostingDto; prefs?: MismatchPrefs | null }) {
  const copy = esPR.recommend.forYou;
  // "Disponible" next to "fuera de tu horario" would contradict itself: the gig is free in Calendar, not in the
  // worker's availability, so that chip is left out.
  const reasons = posting.mismatches.includes(MISMATCH.schedule)
    ? posting.reasons.filter((key) => key !== 'matching.reason.available')
    : posting.reasons;
  const town = townName(posting.restaurant.townCode) ?? posting.restaurant.townCode;
  return (
    <article className={cn('flex flex-col gap-3 rounded-panel border border-divider bg-surface p-4 shadow-soft', interactiveCardClasses)}>
      <header className="flex items-start gap-3">
        <Avatar src={posting.restaurant.logoUrl} name={posting.restaurant.name} shape="square" size={48} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-lg font-semibold text-foreground">{POSITION_LABELS[posting.positionCode]}</h2>
          <p className="text-sm text-muted-foreground">{`${posting.restaurant.name} · ${town}`}</p>
          <CuisineChips cuisineTypes={posting.restaurant.cuisineTypes} />
        </div>
      </header>
      <p className="text-sm text-foreground">{formatWindow(posting.startAt, posting.endAt)}</p>
      <p className="text-sm font-semibold text-foreground">{`${formatMoney(posting.hourlyRateCents)}${copy.perHour}`}</p>
      <div>
        <TipBadge policy={posting.tipPolicy} />
      </div>
      <PreferenceMismatches posting={posting} prefs={prefs} />
      <ReasonChips reasons={reasons} />
      <div className="flex flex-wrap items-start gap-2">
        <Link href={`/gigs/${posting.id}`} className={buttonVariants()}>
          {copy.openGig}
        </Link>
        <ViewDetailsButton id={posting.id} name={posting.restaurant.name} />
      </div>
    </article>
  );
}
