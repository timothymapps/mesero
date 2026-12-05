import Link from 'next/link';
import { POSITION_LABELS, type PostingDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { formatWindow } from 'components/gigs/format';

/** Plain links (no client JS): `?posting=<id>` selects the posting whose workers are shown. */
export function PostingPicker({ basePath, postings, selectedId }: { basePath: string; postings: readonly PostingDto[]; selectedId: string | null }) {
  return (
    <nav aria-label={esPR.recommend.fillGaps.postingsLegend} className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-foreground">{esPR.recommend.fillGaps.postingsLegend}</h2>
      <ul className="flex flex-col gap-2">
        {postings.map((p) => {
          const selected = p.id === selectedId;
          return (
            <li key={p.id}>
              <Link
                href={`${basePath}?posting=${encodeURIComponent(p.id)}`}
                aria-current={selected ? 'true' : undefined}
                className={`block min-h-control rounded-control border px-3 py-2 text-base ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-divider bg-surface text-foreground hover:bg-accent'}`}
              >
                {`${POSITION_LABELS[p.positionCode]} · ${formatWindow(p.startAt, p.endAt)}`}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
