'use client';

import { CuisinePicker } from 'components/common/CuisinePicker';
import { controlClasses } from 'components/ui/input';
import { buttonVariants } from 'components/ui/button';
import { cn } from 'lib/utils';
import { useId, useState, type FormEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import {
  MUNICIPIOS,
  POSITION_LABELS,
  TIME_BAND_LABELS,
  type CuisineType,
  type PositionCode,
  type PutProfileBody,
  type TimeBand,
  type TownCode,
  type WorkerProfileDto,
} from '@mesero/contracts';
import { saveMyProfile } from './actions';
import TownMap from './TownMap';

const P = esPR.me.profile;
const POSITIONS = Object.keys(POSITION_LABELS) as PositionCode[];
const BANDS = Object.keys(TIME_BAND_LABELS) as TimeBand[];
const TOWNS = [...MUNICIPIOS].sort((a, b) => a.name.localeCompare(b.name, 'es'));
const fieldClass = controlClasses;

export interface ProfileFormProps {
  /** The saved profile, or null before the first save. */
  initial: WorkerProfileDto | null;
  /** Prefill for a first save: first word of the session name. */
  suggestedFirstName: string;
  /** Prefill for a first save: first letter of the last word of the session name. */
  suggestedLastInitial: string;
  /** Read-only flag from the verification state. Never editable here. */
  phoneVerified: boolean;
}

interface Draft {
  firstName: string;
  lastInitial: string;
  bio: string;
  positions: PositionCode[];
  cuisineTypes: CuisineType[];
  townCodes: TownCode[];
  preferredDays: number[];
  preferredBands: TimeBand[];
  maxHours: string;
  minRate: string;
  minShift: string;
  maxShift: string;
  discoverable: boolean;
}

function draftFrom(p: ProfileFormProps): Draft {
  const i = p.initial;
  if (!i) {
    return {
      firstName: p.suggestedFirstName,
      lastInitial: p.suggestedLastInitial,
      bio: '',
      positions: [],
      cuisineTypes: [],
      townCodes: [],
      preferredDays: [],
      preferredBands: [],
      maxHours: '',
      minRate: '',
      minShift: '',
      maxShift: '',
      discoverable: false,
    };
  }
  return {
    firstName: i.firstName,
    lastInitial: i.lastInitial,
    bio: i.bio ?? '',
    positions: i.positions,
    cuisineTypes: i.cuisineTypes ?? [],
    townCodes: i.townCodes,
    preferredDays: i.preferredDays,
    preferredBands: i.preferredBands,
    maxHours: i.maxHoursPerWeek == null ? '' : String(i.maxHoursPerWeek),
    minRate: i.minHourlyCents == null ? '' : (i.minHourlyCents / 100).toFixed(2),
    minShift: i.minShiftMinutes == null ? '' : String(i.minShiftMinutes / 60),
    maxShift: i.maxShiftMinutes == null ? '' : String(i.maxShiftMinutes / 60),
    discoverable: i.discoverable,
  };
}

/** "12.50" to 1250 cents. Empty gives null; anything else that is not dollars and cents gives undefined. */
function parseDollars(raw: string): number | null | undefined {
  const s = raw.trim();
  if (s === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return undefined;
  const [whole = '0', frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** "4.5" hours to 270 minutes. Empty gives null; anything non-positive or non-numeric gives undefined. */
function parseHoursToMinutes(raw: string): number | null | undefined {
  const s = raw.trim();
  if (s === '') return null;
  const hours = Number(s);
  if (!Number.isFinite(hours) || hours <= 0) return undefined;
  return Math.round(hours * 60);
}

/** Whole hours per week. Empty gives null; anything that is not a whole number gives undefined. */
function parseWholeHours(raw: string): number | null | undefined {
  const s = raw.trim();
  if (s === '') return null;
  if (!/^\d+$/.test(s)) return undefined;
  return Number(s);
}

function toPayload(d: Draft): PutProfileBody | null {
  const maxHoursPerWeek = parseWholeHours(d.maxHours);
  const minHourlyCents = parseDollars(d.minRate);
  const minShiftMinutes = parseHoursToMinutes(d.minShift);
  const maxShiftMinutes = parseHoursToMinutes(d.maxShift);
  if (maxHoursPerWeek === undefined || minHourlyCents === undefined) return null;
  if (minShiftMinutes === undefined || maxShiftMinutes === undefined) return null;
  return {
    firstName: d.firstName,
    lastInitial: d.lastInitial,
    bio: d.bio,
    positions: d.positions,
    cuisineTypes: d.cuisineTypes,
    townCodes: d.townCodes,
    preferredDays: d.preferredDays,
    preferredBands: d.preferredBands,
    maxHoursPerWeek,
    minHourlyCents,
    minShiftMinutes,
    maxShiftMinutes,
    discoverable: d.discoverable,
  };
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function errorText(code: string): string {
  const errors: Record<string, string | undefined> = P.errors;
  return (Object.prototype.hasOwnProperty.call(errors, code) ? errors[code] : undefined) ?? P.errors.generic;
}

export function ProfileForm(props: ProfileFormProps) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(props));
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ids = {
    firstName: useId(),
    lastInitial: useId(),
    bio: useId(),
    maxHours: useId(),
    minRate: useId(),
    minShift: useId(),
    maxShift: useId(),
    discoverable: useId(),
  };

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus(null);
    setError(null);
    const payload = toPayload(draft);
    if (!payload) {
      setError(P.errors.VALIDATION);
      return;
    }
    setPending(true);
    try {
      const result = await saveMyProfile(payload);
      if (result.ok) setStatus(P.saved);
      else setError(errorText(result.code));
    } catch {
      setError(P.errors.generic);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-8" onSubmit={onSubmit} noValidate>
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-gray-900">{P.basicsTitle}</h2>
        <p className="text-sm text-gray-700" aria-live="polite">
          <span className="rounded-full border border-gray-300 px-2 py-0.5 text-xs font-medium">
            {props.phoneVerified ? P.phoneVerified : P.phoneUnverified}
          </span>
        </p>
        <div className="flex flex-wrap gap-4">
          <label htmlFor={ids.firstName} className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {P.firstName}
            <input
              id={ids.firstName}
              type="text"
              maxLength={60}
              required
              className={fieldClass}
              value={draft.firstName}
              onChange={(e) => set('firstName', e.target.value)}
            />
          </label>
          <label htmlFor={ids.lastInitial} className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {P.lastInitial}
            <input
              id={ids.lastInitial}
              type="text"
              maxLength={1}
              required
              aria-describedby={`${ids.lastInitial}-help`}
              className={cn(fieldClass, 'w-20')}
              value={draft.lastInitial}
              onChange={(e) => set('lastInitial', e.target.value)}
            />
            <span id={`${ids.lastInitial}-help`} className="text-sm text-muted-foreground">
              {P.lastInitialHelp}
            </span>
          </label>
        </div>
        <label htmlFor={ids.bio} className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
          {P.bio}
          <textarea
            id={ids.bio}
            maxLength={1000}
            rows={4}
            aria-describedby={`${ids.bio}-help`}
            className={fieldClass}
            value={draft.bio}
            onChange={(e) => set('bio', e.target.value)}
          />
        </label>
        {/* Outside the label, so the field's accessible name stays "Sobre mí" (aria-describedby reads this). */}
        <span id={`${ids.bio}-help`} className="text-sm text-muted-foreground">
          {P.bioHelp}
        </span>
      </section>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-base font-semibold text-gray-900">{P.positionsTitle}</legend>
        {POSITIONS.map((code) => (
          <label key={code} className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={draft.positions.includes(code)}
              onChange={() => set('positions', toggle(draft.positions, code))}
            />
            {POSITION_LABELS[code]}
          </label>
        ))}
      </fieldset>

      <CuisinePicker
        legend={P.cuisineTitle}
        helper={P.cuisineHelp}
        value={draft.cuisineTypes}
        onChange={(next) => set('cuisineTypes', next)}
      />

      <fieldset className="flex flex-col gap-2">
        <legend className="text-base font-semibold text-gray-900">{P.townsTitle}</legend>
        <p className="text-sm text-muted-foreground">{P.townsHelp}</p>
        <TownMap selected={draft.townCodes} onToggle={(code) => set('townCodes', toggle(draft.townCodes, code))} />
        <details>
          <summary className="cursor-pointer text-sm text-gray-700 underline">{P.townsList}</summary>
        <div className="mt-2 grid max-h-72 grid-cols-2 gap-x-6 gap-y-1 overflow-y-auto pr-2 sm:grid-cols-3">
          {TOWNS.map((town) => (
            <label key={town.code} className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={draft.townCodes.includes(town.code as TownCode)}
                onChange={() => set('townCodes', toggle(draft.townCodes, town.code as TownCode))}
              />
              {town.name}
            </label>
          ))}
        </div>
        </details>
      </fieldset>

      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold text-gray-900">{P.preferencesTitle}</h2>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-gray-700">{P.daysTitle}</legend>
          <div className="flex flex-wrap gap-4">
            {P.days.map((name, day) => (
              <label key={name} className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={draft.preferredDays.includes(day)}
                  onChange={() => set('preferredDays', toggle(draft.preferredDays, day))}
                />
                {name}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-gray-700">{P.bandsTitle}</legend>
          <div className="flex flex-wrap gap-4">
            {BANDS.map((band) => (
              <label key={band} className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={draft.preferredBands.includes(band)}
                  onChange={() => set('preferredBands', toggle(draft.preferredBands, band))}
                />
                {TIME_BAND_LABELS[band]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-4">
          <label htmlFor={ids.maxHours} className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {P.maxHours}
            <input
              id={ids.maxHours}
              type="number"
              min={1}
              max={84}
              step={1}
              aria-describedby={`${ids.maxHours}-help`}
              className={cn(fieldClass, 'w-28')}
              value={draft.maxHours}
              onChange={(e) => set('maxHours', e.target.value)}
            />
            <span id={`${ids.maxHours}-help`} className="text-sm text-muted-foreground">
              {P.maxHoursHelp}
            </span>
          </label>
          <label htmlFor={ids.minRate} className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {P.minRate}
            <input
              id={ids.minRate}
              type="text"
              inputMode="decimal"
              aria-describedby={`${ids.minRate}-help`}
              className={cn(fieldClass, 'w-28')}
              value={draft.minRate}
              onChange={(e) => set('minRate', e.target.value)}
            />
            <span id={`${ids.minRate}-help`} className="text-sm text-muted-foreground">
              {P.minRateHelp}
            </span>
          </label>
        </div>
        <div className="flex flex-wrap gap-4">
          <label htmlFor={ids.minShift} className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {P.minShift}
            <input
              id={ids.minShift}
              type="number"
              min={0.5}
              max={16}
              step={0.5}
              aria-describedby={`${ids.minShift}-help`}
              className={cn(fieldClass, 'w-28')}
              value={draft.minShift}
              onChange={(e) => set('minShift', e.target.value)}
            />
          </label>
          <label htmlFor={ids.maxShift} className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            {P.maxShift}
            <input
              id={ids.maxShift}
              type="number"
              min={0.5}
              max={16}
              step={0.5}
              aria-describedby={`${ids.maxShift}-help`}
              className={cn(fieldClass, 'w-28')}
              value={draft.maxShift}
              onChange={(e) => set('maxShift', e.target.value)}
            />
          </label>
          <p id={`${ids.minShift}-help`} className="self-end text-sm text-muted-foreground">
            {P.shiftHelp}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.discoverable} className="flex items-center gap-2 text-sm text-gray-700">
            <input
              id={ids.discoverable}
              type="checkbox"
              aria-describedby={`${ids.discoverable}-help`}
              checked={draft.discoverable}
              onChange={(e) => set('discoverable', e.target.checked)}
            />
            {P.discoverable}
          </label>
          <p id={`${ids.discoverable}-help`} className="text-sm text-muted-foreground">
            {P.discoverableHelp}
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className={buttonVariants()}
        >
          {pending ? P.saving : P.save}
        </button>
        {status ? (
          <p role="status" className="text-sm text-green-700">
            {status}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
