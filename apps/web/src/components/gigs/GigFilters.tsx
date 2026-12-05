import { POSITION_LABELS, TipPolicy, type CuisineType, type PositionCode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { CUISINE_OPTIONS, POSITION_OPTIONS, townOptions, type GigFilterValues } from './query';

const FIELD = 'flex min-w-48 flex-col gap-1.5 text-sm font-semibold text-foreground';

/** A plain GET form to /gigs: submitting reloads the board with the filters in the query string. No client JS. */
export function GigFilters({ action, values }: { action: string; values: GigFilterValues }) {
  const copy = esPR.gigs;
  return (
    <form method="get" action={action} className="flex flex-col gap-4 rounded-panel border border-divider bg-surface p-4 shadow-soft">
      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-2 text-sm font-semibold text-foreground">{copy.filtersLegend}</legend>
        <label className={FIELD}>
          {copy.town}
          <select name="town" defaultValue={values.town} className={controlClasses}>
            <option value="">{copy.anyTown}</option>
            {townOptions().map((town) => (
              <option key={town.code} value={town.code}>
                {town.name}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.position}
          <select name="position" defaultValue={values.position} className={controlClasses}>
            <option value="">{copy.anyPosition}</option>
            {POSITION_OPTIONS.map((code: PositionCode) => (
              <option key={code} value={code}>
                {POSITION_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.cuisine}
          <select name="cuisine" defaultValue={values.cuisine} className={controlClasses}>
            <option value="">{copy.anyCuisine}</option>
            {CUISINE_OPTIONS.map((code: CuisineType) => (
              <option key={code} value={code}>
                {esPR.common.cuisine.types[code]}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.date}
          <input name="date" type="date" defaultValue={values.date} className={controlClasses} />
        </label>
        <label className={FIELD}>
          {copy.minRate}
          <input name="minRate" type="number" inputMode="decimal" min="0" step="0.01" defaultValue={values.minRate} className={controlClasses} />
        </label>
        <label className={FIELD}>
          {copy.tips}
          <select name="tips" defaultValue={values.tips} className={controlClasses}>
            <option value="">{copy.anyTips}</option>
            {TipPolicy.options.map((policy) => (
              <option key={policy} value={policy}>
                {copy.tipPolicy[policy]}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <div>
        <Button type="submit">{copy.applyFilters}</Button>
      </div>
    </form>
  );
}
