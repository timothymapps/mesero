import type { TipPolicy } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';

const TONE: Record<TipPolicy, string> = {
  POOLED: 'bg-amber-50 text-amber-900 ring-amber-200',
  INDIVIDUAL: 'bg-sky-50 text-sky-900 ring-sky-200',
  NONE: 'bg-gray-100 text-gray-800 ring-gray-300',
};

/** The tip policy as a badge: "Propinas: pozo común", "Propinas: individuales" or "Sin propinas". */
export function TipBadge({ policy }: { policy: TipPolicy }) {
  return (
    <span data-tip-policy={policy} className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE[policy]}`}>
      {esPR.gigs.tipPolicy[policy]}
    </span>
  );
}
