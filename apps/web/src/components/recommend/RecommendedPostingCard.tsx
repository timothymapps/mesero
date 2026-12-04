import Link from 'next/link';
import { POSITION_LABELS, townName } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { formatMoney, formatWindow } from 'components/gigs/format';
import { TipBadge } from 'components/gigs/TipBadge';
import { ReasonChips } from './ReasonChips';
import type { RankedPostingDto } from './types';

/** An open posting ranked for the signed-in worker. Links to the public gig detail page. */
export function RecommendedPostingCard({ posting }: { posting: RankedPostingDto }) {
  const copy = esPR.recommend.forYou;
  const town = townName(posting.restaurant.townCode) ?? posting.restaurant.townCode;
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <header className="flex items-start gap-3">
        <Avatar src={posting.restaurant.logoUrl} name={posting.restaurant.name} shape="square" size={48} />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-lg font-semibold text-gray-900">{POSITION_LABELS[posting.positionCode]}</h2>
          <p className="text-sm text-gray-700">{`${posting.restaurant.name} · ${town}`}</p>
        </div>
      </header>
      <p className="text-sm text-gray-800">{formatWindow(posting.startAt, posting.endAt)}</p>
      <p className="text-sm font-semibold text-gray-900">{`${formatMoney(posting.hourlyRateCents)}${copy.perHour}`}</p>
      <div>
        <TipBadge policy={posting.tipPolicy} />
      </div>
      <ReasonChips reasons={posting.reasons} />
      <div>
        <Link href={`/gigs/${posting.id}`} className="inline-flex rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700">
          {copy.openGig}
        </Link>
      </div>
    </article>
  );
}
