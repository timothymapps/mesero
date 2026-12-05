import { CuisineType, POSITION_LABELS, type PositionCode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { townOptions, type FilterValues } from './query';

const POSITION_OPTIONS = Object.keys(POSITION_LABELS) as PositionCode[];
const RATING_OPTIONS = [1, 2, 3, 4, 5] as const;
const CUISINE_OPTIONS = CuisineType.options;
const FIELD = 'flex min-w-48 flex-col gap-1.5 text-sm font-semibold text-foreground';

/** A plain GET form: submitting it reloads the page with the filters in the query string. No client JavaScript. */
export function FindStaffFilters({ action, values }: { action: string; values: FilterValues }) {
  const copy = esPR.owner.findStaff;
  return (
    <form method="get" action={action} className="flex flex-col gap-4 rounded-panel border border-divider bg-surface p-4 shadow-soft">
      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-2 text-sm font-semibold text-foreground">{copy.filtersLegend}</legend>
        <label className={FIELD}>
          {copy.position}
          <select name="positionCode" defaultValue={values.positionCode} className={controlClasses}>
            <option value="">{copy.anyPosition}</option>
            {POSITION_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {POSITION_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.town}
          <select name="townCode" defaultValue={values.townCode} className={controlClasses}>
            <option value="">{copy.anyTown}</option>
            {townOptions().map((town) => (
              <option key={town.code} value={town.code}>
                {town.name}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.minRating}
          <select name="minRating" defaultValue={values.minRating} className={controlClasses}>
            <option value="">{copy.anyRating}</option>
            {RATING_OPTIONS.map((r) => (
              <option key={r} value={String(r)}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.cuisine}
          <select name="cuisine" defaultValue={values.cuisine} className={controlClasses}>
            <option value="">{copy.anyCuisine}</option>
            {CUISINE_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {esPR.common.cuisine.types[code]}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.text}
          <input name="q" type="search" maxLength={80} defaultValue={values.q} className={controlClasses} />
        </label>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{copy.availabilityHint}</p>
        <div className="flex flex-wrap gap-4">
          <label className={FIELD}>
            {copy.day}
            <input name="day" type="date" defaultValue={values.day} className={controlClasses} />
          </label>
          <label className={FIELD}>
            {copy.start}
            <input name="start" type="time" defaultValue={values.start} className={controlClasses} />
          </label>
          <label className={FIELD}>
            {copy.end}
            <input name="end" type="time" defaultValue={values.end} className={controlClasses} />
          </label>
        </div>
      </fieldset>

      <div>
        <Button type="submit">{copy.submit}</Button>
      </div>
    </form>
  );
}
