// "Tipos de cocina" on cards (T1700): at most two chips, then "+N" for the rest. Same chip look as PositionChips.
import type { CuisineType } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';

const C = esPR.common.cuisine;
/** Spanish label per code; typed against the contract so a new CuisineType without a label fails typecheck. */
export const CUISINE_LABELS: Readonly<Record<CuisineType, string>> = C.types;
/** Cuisine codes in list order, for pickers. */
export const CUISINE_CODES = Object.keys(CUISINE_LABELS) as CuisineType[];

const VISIBLE = 2;
const chipClass = 'rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700';

/**
 * Renders nothing for an empty (or missing, from an older service) list. `limit` is how many chips show before "+N":
 * 2 on cards, `Infinity` in "Ver detalles" (T1702).
 */
export function CuisineChips({ cuisineTypes, limit = VISIBLE }: { cuisineTypes?: readonly CuisineType[] | null; limit?: number }) {
  const known = (cuisineTypes ?? []).filter((code) => Object.prototype.hasOwnProperty.call(CUISINE_LABELS, code));
  if (known.length === 0) return null;
  const shown = known.slice(0, limit);
  const rest = known.slice(shown.length);
  return (
    <ul aria-label={C.label} className="flex flex-wrap gap-1">
      {shown.map((code) => (
        <li key={code} className={chipClass}>
          {CUISINE_LABELS[code]}
        </li>
      ))}
      {rest.length > 0 ? (
        <li className={chipClass} title={rest.map((code) => CUISINE_LABELS[code]).join(', ')}>
          <span aria-hidden="true">{C.more.replace('{count}', String(rest.length))}</span>
          <span className="sr-only">{C.moreLabel.replace('{count}', String(rest.length))}</span>
        </li>
      ) : null}
    </ul>
  );
}
