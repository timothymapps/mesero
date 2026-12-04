import { POSITION_LABELS, type PositionCode } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { townOptions, type FilterValues } from './query';

const POSITION_OPTIONS = Object.keys(POSITION_LABELS) as PositionCode[];
const RATING_OPTIONS = [1, 2, 3, 4, 5] as const;
const FIELD = 'flex flex-col gap-1 text-sm text-gray-700';
const INPUT = 'rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900';

/** A plain GET form: submitting it reloads the page with the filters in the query string. No client JavaScript. */
export function FindStaffFilters({ action, values }: { action: string; values: FilterValues }) {
  const copy = esPR.owner.findStaff;
  return (
    <form method="get" action={action} className="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white p-4">
      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-2 text-sm font-medium text-gray-900">{copy.filtersLegend}</legend>
        <label className={FIELD}>
          {copy.position}
          <select name="positionCode" defaultValue={values.positionCode} className={INPUT}>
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
          <select name="townCode" defaultValue={values.townCode} className={INPUT}>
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
          <select name="minRating" defaultValue={values.minRating} className={INPUT}>
            <option value="">{copy.anyRating}</option>
            {RATING_OPTIONS.map((r) => (
              <option key={r} value={String(r)}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          {copy.text}
          <input name="q" type="search" maxLength={80} defaultValue={values.q} className={INPUT} />
        </label>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <p className="text-xs text-gray-600">{copy.availabilityHint}</p>
        <div className="flex flex-wrap gap-4">
          <label className={FIELD}>
            {copy.day}
            <input name="day" type="date" defaultValue={values.day} className={INPUT} />
          </label>
          <label className={FIELD}>
            {copy.start}
            <input name="start" type="time" defaultValue={values.start} className={INPUT} />
          </label>
          <label className={FIELD}>
            {copy.end}
            <input name="end" type="time" defaultValue={values.end} className={INPUT} />
          </label>
        </div>
      </fieldset>

      <div>
        <button type="submit" className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white">
          {copy.submit}
        </button>
      </div>
    </form>
  );
}
