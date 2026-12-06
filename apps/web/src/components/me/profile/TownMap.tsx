'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { townName, type TownCode } from '@mesero/contracts';
import { PR_MAP_VIEWBOX, PR_MUNICIPIO_PATHS } from './pr-map';

const P = esPR.me.profile;
const CODES = Object.keys(PR_MUNICIPIO_PATHS) as TownCode[];

export interface TownMapProps {
  selected: readonly TownCode[];
  onToggle: (code: TownCode) => void;
}

/**
 * Clickable map of Puerto Rico's municipios: selected towns are green. Each town is a toggle (role="checkbox")
 * reachable with Tab and switched with Space or Enter, so the map works without a mouse; the checkbox list below
 * it in the form stays as the plain alternative.
 */
export default function TownMap({ selected, onToggle }: TownMapProps) {
  const [hover, setHover] = useState<TownCode | null>(null);
  const isOn = (code: TownCode) => selected.includes(code);
  return (
    <div className="flex flex-col gap-1">
      <svg
        viewBox={PR_MAP_VIEWBOX}
        role="group"
        aria-label={P.townsMapLabel}
        className="w-full rounded-lg border border-gray-200 bg-sky-50"
      >
        {CODES.map((code) => {
          const name = townName(code) ?? code;
          const on = isOn(code);
          return (
            <path
              key={code}
              d={PR_MUNICIPIO_PATHS[code]}
              role="checkbox"
              aria-checked={on}
              aria-label={name}
              tabIndex={0}
              data-town={code}
              onClick={() => onToggle(code)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  onToggle(code);
                }
              }}
              onMouseEnter={() => setHover(code)}
              onMouseLeave={() => setHover((h) => (h === code ? null : h))}
              onFocus={() => setHover(code)}
              onBlur={() => setHover((h) => (h === code ? null : h))}
              className={`cursor-pointer stroke-white outline-none transition-motion-colors ${
                on ? 'fill-green-600 hover:fill-green-700 focus:fill-green-700' : 'fill-gray-300 hover:fill-gray-400 focus:fill-gray-400'
              }`}
              strokeWidth={1}
            >
              <title>{name}</title>
            </path>
          );
        })}
      </svg>
      <p className="min-h-5 text-sm text-gray-700" aria-live="polite">
        {hover ? (
          <>
            <span className="font-medium">{townName(hover)}</span>
            {isOn(hover) ? ` · ${P.townsMapSelected}` : ''}
          </>
        ) : (
          P.townsMapCount(selected.length)
        )}
      </p>
    </div>
  );
}
