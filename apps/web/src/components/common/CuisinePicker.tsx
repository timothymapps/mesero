// "Tipos de cocina" checkbox group (T1700), used by RestaurantForm and the worker's Mi perfil. Optional, at most
// MAX_CUISINE_TYPES: once the limit is reached the unchecked boxes are disabled (the server checks the limit too).
import { MAX_CUISINE_TYPES, type CuisineType } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { useId } from 'react';
import { CUISINE_CODES, CUISINE_LABELS } from './CuisineChips';

export interface CuisinePickerProps {
  legend: string;
  helper: string;
  value: readonly CuisineType[];
  onChange: (next: CuisineType[]) => void;
  /** Field error text, if any. */
  error?: string;
  legendClassName?: string;
}

export function CuisinePicker({ legend, helper, value, onChange, error, legendClassName }: CuisinePickerProps) {
  const id = useId();
  const full = value.length >= MAX_CUISINE_TYPES;
  const describedBy = [`${id}-help`, error ? `${id}-error` : null].filter(Boolean).join(' ');

  function toggle(code: CuisineType) {
    if (value.includes(code)) onChange(value.filter((c) => c !== code));
    else if (!full) onChange([...value, code]);
  }

  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={describedBy}>
      <legend className={legendClassName ?? 'text-base font-semibold text-gray-900'}>{legend}</legend>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        {helper}
        {full ? ` ${esPR.common.cuisine.max}` : null}
      </p>
      <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
        {CUISINE_CODES.map((code) => {
          const checked = value.includes(code);
          return (
            <label key={code} className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                name="cuisineTypes"
                value={code}
                checked={checked}
                disabled={!checked && full}
                onChange={() => toggle(code)}
              />
              {CUISINE_LABELS[code]}
            </label>
          );
        })}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
