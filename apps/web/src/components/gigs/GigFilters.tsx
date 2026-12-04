import { POSITION_LABELS, TipPolicy, type PositionCode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { POSITION_OPTIONS, townOptions, type GigFilterValues } from './query';

const FIELD = 'flex flex-col gap-1 text-sm text-gray-700';
const INPUT = 'rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900';

/** A plain GET form to /gigs: submitting reloads the board with the filters in the query string. No client JS. */
export function GigFilters({ action, values }: { action: string; values: GigFilterValues }) {
  const copy = esPR.gigs;
  return (
    <form method="get" action={action} className="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white p-4">
      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-2 text-sm font-medium text-gray-900">{copy.filtersLegend}</legend>
        <label className={FIELD}>
          {copy.town}
          <select name="town" defaultValue={values.town} className={INPUT}>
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
          <select name="position" defaultValue={values.position} className={INPUT}>
            <option value="">{copy.anyPosition}</option>
            {POSITION_OPTIONS.map((code: PositionCode) => (
              <option key={code} value={code}>
                {POSITION_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.date}
          <input name="date" type="date" defaultValue={values.date} className={INPUT} />
        </label>
        <label className={FIELD}>
          {copy.minRate}
          <input name="minRate" type="number" inputMode="decimal" min="0" step="0.01" defaultValue={values.minRate} className={INPUT} />
        </label>
        <label className={FIELD}>
          {copy.tips}
          <select name="tips" defaultValue={values.tips} className={INPUT}>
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
        <button type="submit" className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700">
          {copy.applyFilters}
        </button>
      </div>
    </form>
  );
}
