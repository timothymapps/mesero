import Link from 'next/link';
import { POSITION_LABELS, townName } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { buttonVariants } from 'components/ui/button';
import { formatMoney, formatWindow } from 'components/gigs/format';
import { TipBadge } from 'components/gigs/TipBadge';
import { ReasonChips } from './ReasonChips';
import type { RankedPostingDto } from './types';

/** An open posting ranked for the signed-in worker. Links to the public gig detail page. */
export function RecommendedPostingCard({ posting }: { posting: RankedPostingDto }) {
  const copy = esPR.recommend.forYou;
  const town = townName(posting.restaurant.townCode) ?? posting.restaurant.townCode;
  return (
    <article className="flex flex-col gap-3 rounded-panel border border-divider bg-surface p-4 shadow-soft">
      <header className="flex items-start gap-3">
        <Avatar src={posting.restaurant.logoUrl} name={posting.restaurant.name} shape="square" size={48} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-lg font-semibold text-foreground">{POSITION_LABELS[posting.positionCode]}</h2>
          <p className="text-sm text-muted-foreground">{`${posting.restaurant.name} · ${town}`}</p>
        </div>
      </header>
      <p className="text-sm text-foreground">{formatWindow(posting.startAt, posting.endAt)}</p>
      <p className="text-sm font-semibold text-foreground">{`${formatMoney(posting.hourlyRateCents)}${copy.perHour}`}</p>
      <div>
        <TipBadge policy={posting.tipPolicy} />
      </div>
      <ReasonChips reasons={posting.reasons} />
      <div>
        <Link href={`/gigs/${posting.id}`} className={buttonVariants()}>
          {copy.openGig}
        </Link>
      </div>
    </article>
  );
}
